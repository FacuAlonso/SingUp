// Shared by web Stage and the native browser's persistent audio tab.
export function installCountdownSound() {
  window.__singupCountdown?.dispose?.();
  let context=null,entry=null,seen=new Set(),generation=0,disposed=false,lastNumber=Infinity,lastPulse=-Infinity,lastPhase=null,lastRevision=-1;
  const voices=new Set();
  const release=voice=>{voices.delete(voice);try{voice.oscillator.disconnect();voice.gain.disconnect();}catch{}};
  const stop=()=>{generation++;for(const voice of voices){try{voice.oscillator.stop();}catch{}release(voice);}voices.clear();};
  const controller={
    sync({active,entryId,seconds,remainingMs,phase,volume=.18,revision}){
      if(disposed)return;
      if(Number.isFinite(revision)){if(revision<lastRevision)return;lastRevision=revision;}
      const restart=(phase==='WAITING'&&lastPhase!=='WAITING')||(phase==='COUNTDOWN'&&lastPhase!==null&&!['COUNTDOWN','WAITING'].includes(lastPhase));
      if(entry!==entryId||restart){
        stop();seen.clear();entry=entryId;lastNumber=Infinity;lastPulse=-Infinity;
      }
      lastPhase=phase;
      if(!active||phase!=='COUNTDOWN'||!Number.isInteger(seconds)||seconds<1||seconds>60||!Number.isFinite(remainingMs)||remainingMs<=0){stop();return;}
      if(seen.has(seconds)||seconds>=lastNumber)return;
      const requestedAt=performance.now();lastNumber=seconds;
      seen.add(seconds);
      if(!Number.isFinite(volume)||volume<=0){stop();return;}
      if(requestedAt-lastPulse<450){generation++;return;}
      stop();
      lastPulse=requestedAt;
      const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;
      try{context??=new Audio();}catch{return;}
      const own=generation;
      // Never queue missed numbers: resuming a tab must not create a beep burst.
      const play=()=>{
        if(disposed||own!==generation||context.state!=='running'||performance.now()-requestedAt>250)return;
        const time=context.currentTime,peak=Math.min(1,Math.max(0,volume))*.22;
        const frequency=seconds===1?880:seconds<=3?660:550,duration=seconds===1?.24:.17;
        for(const [ratio,level] of [[1,1],[1.5,.16]]){
          const oscillator=context.createOscillator(),gain=context.createGain();
          oscillator.type='sine';oscillator.frequency.setValueAtTime(frequency*ratio,time);
          gain.gain.setValueAtTime(.0001,time);gain.gain.exponentialRampToValueAtTime(Math.max(.0001,peak*level),time+.012);
          gain.gain.exponentialRampToValueAtTime(.0001,time+duration);
          const voice={oscillator,gain};oscillator.connect(gain);gain.connect(context.destination);voices.add(voice);
          oscillator.onended=()=>release(voice);
          oscillator.start(time);oscillator.stop(time+duration+.02);
        }
      };
      if(context.state==='suspended')context.resume().then(play).catch(()=>{});else play();
    },
    stop,
    dispose(){if(disposed)return;disposed=true;stop();context?.close().catch(()=>{});context=null;}
  };
  window.__singupCountdown=controller;
  return controller;
}
