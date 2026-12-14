export type TimingEvent={stage:string;ms:number;details?:Record<string,unknown>};
export type Diagnostic={id:string;action:string;nodeId:string|null;createdAt:string;status:string;elapsedMs?:number;events:TimingEvent[];metadata:Record<string,unknown>;client:Record<string,number>;input?:Record<string,unknown>};
