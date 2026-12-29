export function createServerClock(monotonic?:()=>number,wall?:()=>number):{now():number;seed(serverTime:number):void;pong(serverTime:number,sentAt:number):boolean;reconnect():void};
