import {NextResponse} from "next/server";
export class HouseholdChangedError extends Error {
  constructor(public status:number,public code:string,message:string){super(message);}
}
export function householdChangedResponse(error:unknown){
  return error instanceof HouseholdChangedError
    ? NextResponse.json({code:error.code,error:error.message,retryable:false},{status:error.status})
    : null;
}
