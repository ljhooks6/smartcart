"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getMealRequestHeaders } from "../lib/meal-request-headers";
import type { GenerationInput, GenerationJob, GenerationRecovery } from "../lib/generation-request";
import { loadStoredJson, saveStoredJson, clearStoredJson } from "../lib/smart-cart-persistence";

type PendingRequest = { requestKey: string; payload: string; jobId?: string };
type StatusCheck = "checking" | "confirmed" | "unavailable" | "denied";
type RecoveryState = Omit<GenerationRecovery, "status"> & { status: GenerationJob["status"] | null };
const pendingKey = (owner: string) => `mealcaddie:pending-generation:${owner}`;
const recoveryKey = (owner: string) => `mealcaddie:generation-recovery:${owner}`;
const isActive = (status?: GenerationJob["status"] | null) => status === "queued" || status === "running";
const reconnectNotice = "We couldn't check your plan. We'll reconnect automatically before starting another request.";
const checkStatusNotice = "Wait until MealCaddie can check your previous request before starting a plan.";

export function useGenerationJob({ userId, enabled, onCompleted }: {
  userId?: string; enabled: boolean; onCompleted: (job: GenerationJob, submitted?: GenerationInput) => void;
}) {
  const owner = userId || "guest";
  const ownerRef = useRef(owner); ownerRef.current = owner;
  const callbackRef = useRef(onCompleted); callbackRef.current = onCompleted;
  const [job, setJob] = useState<GenerationJob | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [showProgress, setShowProgress] = useState(false);
  const [viewOwner, setViewOwner] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<RecoveryState | null>(null);
  const [statusCheck, setStatusCheck] = useState<StatusCheck>("checking");
  const startLock = useRef<string | null>(null);
  const pollEpoch = useRef(0);
  const activeJob = useRef<GenerationJob | null>(null);
  const recoveryRef = useRef<RecoveryState | null>(null);
  const review = useRef<{ jobId: string; revision: string } | null>(null);
  const confirmed = useRef(false);
  const pollingOwner = useRef<string | null>(null);
  const applied = useRef<string | null>(null);
  const apply = useCallback((next: GenerationJob | null, expectedOwner: string) => {
    if (ownerRef.current !== expectedOwner) return;
    activeJob.current = next; setJob(next);
    let submitted: GenerationInput | undefined;
    if (next && !isActive(next.status)) {
      const key = pendingKey(expectedOwner);
      const pending=loadStoredJson<PendingRequest>(key);
      if (pending && (pending.jobId === next.id || pending.requestKey === next.requestKey)) {
        try { submitted=JSON.parse(pending.payload) as GenerationInput; } catch { /* Recover the plan without using the snapshot. */ }
        clearStoredJson(key);
      }
    }
    if (next?.status === "completed" && applied.current !== next.id) {
      const result = next.result as { meals?: unknown; desserts?: unknown } | null;
      if (!result || !Array.isArray(result.meals) || !Array.isArray(result.desserts)) {
        setMessage("We couldn't open this plan. Please start a new plan."); return;
      }
      applied.current = next.id;
      saveStoredJson(`mealcaddie:applied-generation:${expectedOwner}`, next.id);
      callbackRef.current(next,submitted);
      setShowProgress(false);
    }
    if (next?.status === "failed") {
      setMessage(next.error || "This plan couldn't finish. Please start a new plan.");
      setShowProgress(false);
    }
  }, []);

  useEffect(() => {
    let canceled = false; let timer: ReturnType<typeof setTimeout> | undefined; let failures = 0;
    pollEpoch.current++; startLock.current = null;
    activeJob.current = null; setJob(null); setMessage(null); setShowProgress(false); setSubmitting(false);
    confirmed.current = false; review.current = null; setStatusCheck("checking");
    pollingOwner.current = enabled ? owner : null;
    setViewOwner(enabled ? owner : null);
    recoveryRef.current = enabled ? loadStoredJson<RecoveryState>(recoveryKey(owner)) : null;
    setRecovery(recoveryRef.current);
    applied.current = loadStoredJson<string>(`mealcaddie:applied-generation:${owner}`);
    if (!enabled) return;
    async function poll() {
      const epoch = pollEpoch.current;
      const isCurrent = () => !canceled && ownerRef.current === owner && epoch === pollEpoch.current && !startLock.current;
      try {
        const headers = await getMealRequestHeaders(userId);
        if (canceled || ownerRef.current !== owner) return;
        const response = await fetch("/api/generate-list", { headers, cache: "no-store", signal: AbortSignal.timeout(15000) });
        const data = await response.json().catch(error => {
          if (response.status === 401 || response.status === 403) return {};
          throw error;
        });
        if (isCurrent()) {
          if (response.status === 401 || response.status === 403) {
            confirmed.current = false; review.current = null;
            setStatusCheck("denied"); apply(null, owner); setShowProgress(false);
            setMessage(data.error || "Restore your account access to check your plan.");
          } else if ((response.status === 409 || response.status === 422) && typeof data.recovery?.jobId === "string" &&
            ["queued", "running", "failed", "completed"].includes(data.recovery.status)) {
            const next: GenerationRecovery = data.recovery;
            if (recoveryRef.current?.jobId !== next.jobId) review.current = null;
            recoveryRef.current = next; setRecovery(next);
            saveStoredJson(recoveryKey(owner), next);
            const key = pendingKey(owner);
            if (!isActive(next.status) && loadStoredJson<PendingRequest>(key)?.jobId === next.jobId) clearStoredJson(key);
            confirmed.current = true; setStatusCheck("confirmed"); failures = 0;
            apply(null, owner); setShowProgress(false); setMessage(null);
          } else {
            if (!response.ok || !("job" in data)) throw new Error("Status unavailable");
            confirmed.current = true; setStatusCheck("confirmed"); failures = 0;
            if (recoveryRef.current) {
              const next = { ...recoveryRef.current, status: data.job?.id === recoveryRef.current.jobId ? data.job.status : null };
              recoveryRef.current = next; setRecovery(next);
              saveStoredJson(recoveryKey(owner), next);
            }
            if (data.job) {
              // A real job response supersedes transient polling errors. The apply
              // function preserves the failed job's actionable error.
              if (data.job.status !== "failed") setMessage(null);
              apply(data.job, owner);
            } else {
              // A rejected POST creates no job. Polling must not erase that
              // submission error just because GET returns { job: null }.
              setMessage(current => current === reconnectNotice || current === checkStatusNotice ? null : current);
              apply(null, owner);
            }
          }
        }
      } catch {
        if (isCurrent()) {
          failures++;
          confirmed.current = false; setStatusCheck("unavailable"); setShowProgress(false);
          setMessage(reconnectNotice);
        }
      }
      if (!canceled) {
        // Also discover jobs started in another tab/device. Slow down when hidden or offline.
        const watching = isActive(activeJob.current?.status) || (confirmed.current && isActive(recoveryRef.current?.status));
        const delay = document.hidden ? 30000 : failures ? Math.min(30000, 5000 * 2 ** Math.min(failures, 3)) : watching ? 4000 : 30000;
        timer = setTimeout(poll, delay);
      }
    }
    void poll();
    return () => { canceled = true; pollingOwner.current = null; if (timer) clearTimeout(timer); };
  }, [owner, userId, enabled, apply]);

  function reviewRecovery(jobId: string, revision: string) {
    if (pollingOwner.current !== owner || ownerRef.current !== owner || recoveryRef.current?.jobId !== jobId) return;
    review.current = { jobId, revision };
  }

  const start = useCallback(async (input: GenerationInput) => {
    if (pollingOwner.current !== owner || ownerRef.current !== owner) return false;
    if (startLock.current) return true;
    if (!confirmed.current) {
      setMessage(checkStatusNotice);
      return false;
    }
    const blocked = recoveryRef.current;
    if (blocked && (isActive(blocked.status) || review.current?.jobId !== blocked.jobId || review.current.revision !== input.householdRevision)) {
      setMessage(isActive(blocked.status)
        ? "The previous request is still settling. Wait for its final status before generating again."
        : "Review your current kitchen preferences before generating again.");
      return false;
    }
    if (isActive(activeJob.current?.status)) {
      setShowProgress(true); return true;
    }
    const startToken = crypto.randomUUID();
    startLock.current = startToken; pollEpoch.current++; setSubmitting(true); setMessage(null); setShowProgress(true);
    const expectedOwner = owner;
    const storageKey = pendingKey(owner);
    const payload = JSON.stringify(input);
    const previous = loadStoredJson<PendingRequest>(storageKey);
    const requestKey = previous?.payload === payload ? previous.requestKey : crypto.randomUUID();
    saveStoredJson(storageKey, { requestKey, payload, jobId: previous?.payload === payload ? previous.jobId : undefined });
    try {
      const headers = await getMealRequestHeaders(userId);
      if (ownerRef.current !== expectedOwner || pollingOwner.current !== expectedOwner || startLock.current !== startToken) return false;
      const response = await fetch("/api/generate-list", { method: "POST", headers: { ...headers, "Idempotency-Key": requestKey }, body: payload, signal: AbortSignal.timeout(20000) });
      const data = await response.json();
      if (ownerRef.current !== expectedOwner || pollingOwner.current !== expectedOwner || startLock.current !== startToken) return false;
      if (data.job) {
        saveStoredJson(storageKey, { requestKey, payload, jobId: data.job.id });
        if (blocked && data.job.id !== blocked.jobId) {
          recoveryRef.current = null; setRecovery(null); review.current = null;
          clearStoredJson(recoveryKey(owner));
        }
        apply(data.job, expectedOwner);
        if (!response.ok) setMessage(data.error || "Your planning request is saved.");
        return true;
      }
      if (!response.ok) {
        if (response.status < 500) clearStoredJson(storageKey);
        const reset = data.resetAt ? ` More plans become available ${new Date(data.resetAt).toLocaleString()}.` : "";
        setMessage((data.error || "Planning is unavailable.") + reset); setShowProgress(false); return false;
      }
      throw new Error("Missing job");
    } catch {
      if (ownerRef.current === expectedOwner && pollingOwner.current === expectedOwner && startLock.current === startToken) {
        confirmed.current = false; setStatusCheck("unavailable");
        setMessage("We couldn't confirm your request. We'll check for a saved plan; Retry uses the same request so it won't count twice.");
        setShowProgress(false);
      }
      return false;
    } finally {
      if (startLock.current === startToken) {
        startLock.current = null; pollEpoch.current++;
        if (ownerRef.current === expectedOwner) setSubmitting(false);
      }
    }
  }, [owner, userId, apply]);
  const visible = enabled && viewOwner === owner;
  const busy = visible && (submitting || (statusCheck === "confirmed" && isActive(job?.status)));
  return {
    job: visible && statusCheck !== "denied" ? job : null, busy,
    message: visible ? message : null, showProgress: visible && showProgress, setShowProgress, start,
    recovery: visible && statusCheck !== "denied" ? recovery : null,
    reviewRecovery,
    statusCheck: visible ? statusCheck : "checking",
  };
}
