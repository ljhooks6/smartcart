const {execFileSync}=require("node:child_process");
const {createHash}=require("node:crypto");
const {mkdtempSync,readFileSync,rmdirSync,unlinkSync,writeFileSync}=require("node:fs");
const path=require("node:path");
const assert=require("node:assert/strict");

const sha=value=>createHash("sha256").update(value).digest("hex");
const hashes={
  "age.exe":"2821a4ed191da07372acd302e5f6feae7a7985e285e1417765ebe74025af45f0",
  "age-keygen.exe":"1549c7049be32695594bedd09bbd352a94b6013a9d5c43364f3c6cd7a09ab61c",
};
const binary=(file,args,input)=>execFileSync(file,args,{
  input,stdio:["pipe","pipe","pipe"],windowsHide:true,timeout:20000,maxBuffer:8*1024*1024,
});
const boundedBuffer=data=>{if(!data.length||data.length>4*1024*1024)throw Error("SYNTHETIC_STREAM_SIZE");return data;};

function restoreEncryptedFixture({docker,container,receipt}) {
  const tools=process.env.MC_AGE_DIRECTORY, output=process.env.MC_ENCRYPTED_REHEARSAL_DIRECTORY;
  if(!tools||!output||!path.isAbsolute(tools)||!path.isAbsolute(output))throw Error("ABSOLUTE_REHEARSAL_PATHS_REQUIRED");
  for(const [file,expected] of Object.entries(hashes))assert.equal(sha(readFileSync(path.join(tools,file))),expected);
  const age=path.join(tools,"age.exe"),keygen=path.join(tools,"age-keygen.exe");
  const version=binary(age,["--version"]).toString("utf8").trim();
  assert.equal(version,"v1.3.2");
  const run=mkdtempSync(path.join(output,"synthetic-ciphertext-"));
  const make=(name,content)=>{
    const file=path.join(run,name);
    writeFileSync(file,content,{flag:"wx"});
    return file;
  };
  let identity, independentlyHeldKey, restoredIdentity, archive, restoredArchive;
  const written=[];
  try{
    identity=binary(keygen,[]);
    independentlyHeldKey=binary(keygen,[]);
    const toRecipient=key=>binary(keygen,["-y"],key).toString("utf8").trim();
    const recipient=toRecipient(identity);
    const recoveryRecipient=toRecipient(independentlyHeldKey);
    assert.notEqual(recipient,recoveryRecipient);
    const recoveryCiphertext=binary(age,["-r",recoveryRecipient],identity);
    const protectedCopy=make("wrapped-synthetic-identity.age",recoveryCiphertext);written.push(protectedCopy);
    identity.fill(0);identity=undefined;

    archive=boundedBuffer(binary(docker,["exec",container,"pg_dump","-h","/lab","-Fc","postgres"]));
    const archiveHash=sha(archive);
    const cipher=binary(age,["-r",recipient],archive);
    assert.ok(cipher.length>archive.length);
    archive.fill(0);archive=undefined;
    const cipherPath=make("synthetic-database.age",cipher);written.push(cipherPath);

    restoredIdentity=binary(age,["-d","-i","-",protectedCopy],independentlyHeldKey);
    assert.equal(toRecipient(restoredIdentity),recipient);
    independentlyHeldKey.fill(0);independentlyHeldKey=undefined;
    restoredArchive=boundedBuffer(binary(age,["-d","-i","-",cipherPath],restoredIdentity));
    assert.equal(sha(restoredArchive),archiveHash);

    const tampered=Buffer.from(cipher);tampered[tampered.length-1]^=1;
    const tamperedPath=make("tampered-fixture.age",tampered);written.push(tamperedPath);
    assert.throws(()=>binary(age,["-d","-i","-",tamperedPath],restoredIdentity),{status:1});
    restoredIdentity.fill(0);restoredIdentity=undefined;
    binary(docker,["exec","-i",container,"pg_restore","-h","/lab/recovery","--exit-on-error","--single-transaction","-d","postgres"],restoredArchive);
    receipt.archiveSHA256=archiveHash;
    receipt.encryption={version,toolsVerified:true,ciphertextSHA256:sha(cipher),decryptedSHA256:sha(restoredArchive),corruptionRejected:true,
      independentlyWrappedKeyRecovered:true,plainArchiveFileCreated:false,plainKeyFileCreated:false};
  }catch(error){
    // Tool diagnostics could include partial output. Preserve only a bounded failure identifier.
    throw Error(error.code==="ETIMEDOUT"?"RECOVERY_TOOL_TIMEOUT":"ENCRYPTED_FIXTURE_VERIFICATION_FAILED");
  }finally{
    for(const buffer of [identity,independentlyHeldKey,restoredIdentity,archive,restoredArchive])buffer?.fill(0);
    for(const file of written)unlinkSync(file);
    rmdirSync(run);
    if(receipt.encryption)receipt.encryption.cleanup="PASS";
  }
}
module.exports={restoreEncryptedFixture};
