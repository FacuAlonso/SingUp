// Copy remembered values to the current keys without losing existing sessions.
export function remembered(storage:Storage,key:string){
  const current=storage.getItem(key);if(current)return current;
  const previous=storage.getItem(key.replace(/^singup-/,'partyk-'));
  if(previous)try{storage.setItem(key,previous);}catch{/* Reading an existing value must still work when storage is full. */}
  return previous;
}
export function forget(storage:Storage,key:string){
  storage.removeItem(key);storage.removeItem(key.replace(/^singup-/,'partyk-'));
}
