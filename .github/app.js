// Tambola Caller — app.js (pips cube, fire blast, 3s roll, uploadable sound/gif)
// Added slider control for blast number size (persisted in localStorage)
(() => {
  const callBtn = document.getElementById('callBtn');
  const autoBtn = document.getElementById('autoBtn');
  const resetBtn = document.getElementById('resetBtn');
  const exportBtn = document.getElementById('exportBtn');
  const autoIntervalInput = document.getElementById('autoInterval');
  const announceChk = document.getElementById('announceChk');
  const beepChk = document.getElementById('beepChk');

  const roller = document.getElementById('roller');
  const rollerNumber = document.getElementById('rollerNumber');
  const diceScene = document.getElementById('diceScene');
  const diceCube = document.getElementById('diceCube');
  const blastOverlay = document.getElementById('blastOverlay');
  const blastNumber = document.getElementById('blastNumber');
  const particlesWrap = document.getElementById('particles');
  const blastFire = document.getElementById('blastFire');

  const rollSoundFile = document.getElementById('rollSoundFile');
  const useUploadedSound = document.getElementById('useUploadedSound');
  const fireGifFile = document.getElementById('fireGifFile');
  const useDefaultFireBtn = document.getElementById('useDefaultFireBtn');

  const numberSizeSlider = document.getElementById('numberSizeSlider');
  const numberSizeValue = document.getElementById('numberSizeValue');

  const historyList = document.getElementById('historyList');
  const board = document.getElementById('board');
  const calledCountEl = document.getElementById('calledCount');
  const remainingCountEl = document.getElementById('remainingCount');

  let pool = [];
  let called = [];
  let autoTimer = null;
  let animating = false;

  // Audio
  let audioCtx = null;
  let synthRolling = { active: false, source: null, gain: null, filter: null };
  let uploadedRollAudio = null; // HTMLAudioElement for uploaded sound
  let uploadedRollURL = null;

  // Persisted setting key
  const LS_KEY_BLAST_SIZE = 'tambola_blast_font_size_px';

  function initPool(){
    pool = [];
    for(let i=1;i<=90;i++) pool.push(i);
    called = [];
    updateUI();
  }

  function updateUI(){
    calledCountEl.textContent = called.length;
    remainingCountEl.textContent = pool.length;
    renderHistory();
    renderBoard();
    callBtn.disabled = pool.length === 0 || animating;
    autoBtn.disabled = pool.length === 0;
    resetBtn.disabled = animating;
  }

  function renderHistory(){
    historyList.innerHTML = '';
    for(const n of called.slice().reverse()){
      const d = document.createElement('div');
      d.className = 'history-item called';
      d.textContent = n;
      historyList.appendChild(d);
    }
  }

  function renderBoard(){
    board.innerHTML = '';
    for(let i=1;i<=90;i++){
      const n = document.createElement('div');
      n.className = 'num' + (called.includes(i) ? ' called' : '');
      n.textContent = i;
      board.appendChild(n);
    }
  }

  function speakText(text){
    if(!announceChk.checked) return;
    if('speechSynthesis' in window){
      const u = new SpeechSynthesisUtterance(String(text));
      u.rate = 0.95;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    }
  }

  // Synthesized rolling noise (fallback)
  function startSynthRolling(){
    if(!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const ctx = audioCtx;
    // white noise buffer
    const bufferSize = ctx.sampleRate * 1.2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for(let i=0;i<bufferSize;i++) data[i] = (Math.random()*2-1) * 0.5;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900 + Math.random()*1400;

    const gain = ctx.createGain();
    gain.gain.value = 0.0001;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start();

    // ramp in
    const now = ctx.currentTime;
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.02);

    synthRolling.active = true;
    synthRolling.source = source;
    synthRolling.filter = filter;
    synthRolling.gain = gain;
  }

  function stopSynthRolling(){
    if(!synthRolling.active) return;
    try{
      const now = audioCtx.currentTime;
      synthRolling.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
      setTimeout(()=>{
        try{ synthRolling.source.stop(); }catch(e){}
        try{ synthRolling.source.disconnect(); }catch(e){}
      }, 300);
    }catch(e){}
    synthRolling.active = false;
    synthRolling.source = null;
    synthRolling.filter = null;
    synthRolling.gain = null;
  }

  // Uploaded sound handling
  rollSoundFile.addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if(!f) return;
    if(uploadedRollAudio){
      uploadedRollAudio.pause();
      uploadedRollAudio.src = '';
      uploadedRollAudio = null;
    }
    if(uploadedRollURL) URL.revokeObjectURL(uploadedRollURL);
    uploadedRollURL = URL.createObjectURL(f);
    uploadedRollAudio = new Audio(uploadedRollURL);
    uploadedRollAudio.loop = true;
    uploadedRollAudio.volume = 0.85;
  });

  // Fire GIF upload handling (replaces roller background & blast fire)
  fireGifFile.addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if(!f) return;
    const url = URL.createObjectURL(f);
    roller.style.setProperty('background-image', `linear-gradient(180deg,#111 0%, #0b0b0b 100%), url('${url}')`);
    roller.style.setProperty('background-size','cover');
    blastFire.style.backgroundImage = `url('${url}')`;
  });

  useDefaultFireBtn.addEventListener('click', () => {
    roller.style.removeProperty('background-image');
    roller.style.removeProperty('background-size');
    blastFire.style.backgroundImage = `url('fire.gif')`;
  });

  // pick random
  function pickRandomFromPool(){
    if(pool.length === 0) return null;
    const idx = Math.floor(Math.random() * pool.length);
    const val = pool[idx];
    pool.splice(idx,1);
    return val;
  }

  // place cube faces (translateZ)
  function placeCubeFaces(){
    const size = diceCube.getBoundingClientRect().width;
    const half = Math.round(size/2);
    const faces = diceCube.querySelectorAll('.face');
    faces.forEach(f => {
      if(f.classList.contains('face-front')) f.style.transform = `translateZ(${half}px)`;
      if(f.classList.contains('face-back')) f.style.transform = `rotateY(180deg) translateZ(${half}px)`;
      if(f.classList.contains('face-right')) f.style.transform = `rotateY(90deg) translateZ(${half}px)`;
      if(f.classList.contains('face-left')) f.style.transform = `rotateY(-90deg) translateZ(${half}px)`;
      if(f.classList.contains('face-top')) f.style.transform = `rotateX(90deg) translateZ(${half}px)`;
      if(f.classList.contains('face-bottom')) f.style.transform = `rotateX(-90deg) translateZ(${half}px)`;
    });
  }

  function clearParticles(){
    particlesWrap.innerHTML = '';
  }

  function spawnParticles(count = 18){
    clearParticles();
    for(let i=0;i<count;i++){
      const p = document.createElement('div');
      p.className = 'particle';
      const dx = (Math.random() * 240 - 120) + 'px';
      const dy = (-120 - Math.random()*120) + 'px';
      p.style.setProperty('--dx', dx);
      p.style.setProperty('--dy', dy);
      p.style.left = (50 + (Math.random()-0.5)*40) + '%';
      p.style.top = (50 + (Math.random()-0.5)*20) + '%';
      p.style.background = (Math.random() > 0.5) ? '#fff' : '#ffd166';
      p.style.animationDelay = (Math.random()*120) + 'ms';
      particlesWrap.appendChild(p);
    }
    setTimeout(clearParticles, 1400);
  }

  // small settle beep
  function smallSettleBeep(){
    if(!beepChk.checked) return;
    try{
      if(!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'sine';
      o.frequency.value = 880;
      g.gain.value = 0.0001;
      o.connect(g);
      g.connect(audioCtx.destination);
      const now = audioCtx.currentTime;
      g.gain.exponentialRampToValueAtTime(0.06, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      o.start(now);
      o.stop(now + 0.14);
    }catch(e){}
  }

  // Apply blast font size (and persist)
  function applyBlastFontSize(px){
    document.documentElement.style.setProperty('--blast-font-size', `${px}px`);
    numberSizeValue.textContent = `${px}px`;
    try{ localStorage.setItem(LS_KEY_BLAST_SIZE, String(px)); }catch(e){}
  }

  // initialize slider from localStorage or default
  function initNumberSizeSlider(){
    let stored = null;
    try{ stored = localStorage.getItem(LS_KEY_BLAST_SIZE); }catch(e){}
    const defaultPx = 90;
    const px = stored ? Number(stored) : defaultPx;
    const v = Math.min(Math.max(px, Number(numberSizeSlider.min)), Number(numberSizeSlider.max));
    numberSizeSlider.value = v;
    applyBlastFontSize(v);
    numberSizeSlider.addEventListener('input', (e) => {
      applyBlastFontSize(Number(e.target.value));
    });
  }

  // animate cube roll and reveal blast with final number
  function animateAndReveal(target){
    animating = true;
    updateUI();

    placeCubeFaces();

    // show cube
    diceScene.classList.remove('hidden');
    rollerNumber.classList.add('visually-hidden');

    // Start audio (uploaded or synth)
    if(useUploadedSound.checked && uploadedRollAudio){
      try{
        uploadedRollAudio.currentTime = 0;
        uploadedRollAudio.play().catch(()=>{ /* may require user gesture */});
      }catch(e){}
    } else {
      startSynthRolling();
    }

    // start cube animation (duration fixed in CSS: 3s)
    diceCube.classList.remove('rolling');
    void diceCube.offsetWidth;
    diceCube.classList.add('rolling');

    const onEnd = (e) => {
      if(e.target !== diceCube) return;
      diceCube.removeEventListener('animationend', onEnd);

      // stop audio
      if(uploadedRollAudio && !uploadedRollAudio.paused){
        try{ uploadedRollAudio.pause(); }catch(e){}
      }
      stopSynthRolling();

      // show blast
      blastNumber.textContent = target;
      blastOverlay.classList.add('show');
      blastOverlay.classList.remove('visually-hidden');

      // spawn particles/confetti
      spawnParticles(20);

      // small settle beep and TTS
      smallSettleBeep();
      speakText("Number " + target);

      // push to called and update UI once displayed
      called.push(target);
      renderHistory();
      renderBoard();
      updateUI();

      // hide blast after a short time
      setTimeout(() => {
        blastOverlay.classList.remove('show');
        diceCube.classList.remove('rolling');
        animating = false;
        updateUI();
      }, 1200);
    };

    diceCube.addEventListener('animationend', onEnd);
  }

  function callNext(){
    if(animating || pool.length === 0) return;
    const target = pickRandomFromPool();
    if(target === null) return;
    animateAndReveal(target);
  }

  function startAuto(){
    const secs = Math.max(1, Number(autoIntervalInput.value) || 5);
    autoBtn.textContent = 'Stop Auto';
    autoTimer = setInterval(()=>{
      if(pool.length === 0) stopAuto();
      else callNext();
    }, Math.max(1200, secs*1000));
  }
  function stopAuto(){
    if(autoTimer) clearInterval(autoTimer);
    autoTimer = null;
    autoBtn.textContent = 'Start Auto';
  }

  // Export simple CSV/log
  function exportLog(){
    const rows = [
      'Called numbers (in order):',
      called.join(', ')
    ];
    const blob = new Blob([rows.join('\n')], {type:'text/plain'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tambola_log.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // keyboard
  window.addEventListener('keydown', (e)=>{
    if(e.code === 'Space'){
      e.preventDefault();
      if(autoTimer) { stopAuto(); return; }
      callNext();
    } else if(e.key === 'r' || e.key === 'R') {
      if(confirm('Reset the game and clear called numbers?')) initPool();
    }
  });

  // wire buttons
  callBtn.addEventListener('click', ()=>callNext());
  autoBtn.addEventListener('click', ()=>{
    if(autoTimer) stopAuto();
    else startAuto();
  });
  resetBtn.addEventListener('click', ()=>{
    if(animating) return;
    if(confirm('Reset the game and clear called numbers?')) initPool();
  });
  exportBtn.addEventListener('click', exportLog);

  // initial board render and pool
  function buildBoardUI(){
    for(let i=1;i<=90;i++){
      const d = document.createElement('div');
      d.className = 'num';
      d.textContent = i;
      board.appendChild(d);
    }
  }

  // on resize reposition faces
  window.addEventListener('resize', () => placeCubeFaces());

  // init
  placeCubeFaces();
  buildBoardUI();
  initPool();
  initNumberSizeSlider();
})();