export type ErrorCode='UNAUTHENTICATED'|'FORBIDDEN'|'NOT_FOUND'|'VALIDATION'|'CONFLICT'|'PERIOD_LOCKED'|'UNBALANCED'|'INSUFFICIENT_STOCK'|'LIMIT_REACHED'|'MODEL_TIMEOUT';
export class AppError extends Error{constructor(public code:ErrorCode,message:string,public fields?:Record<string,string>){super(message)}}
export const err=(c:ErrorCode,m:string,f?:Record<string,string>)=>new AppError(c,m,f);
