(function(){
"use strict";

/* ============================ SETUP ============================ */
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = cv.width, H = cv.height;
const overlay = document.getElementById('overlay');
const ovContent = document.getElementById('ovContent');
const rotateMsg = document.getElementById('rotateMsg');
const wrapEl = document.getElementById('wrap');
const bgMusic = document.getElementById('bgMusic');
bgMusic.volume = 1.0;

const sfxCache = {};
function playSfx(src, volume){
  try{
    let base = sfxCache[src];
    if(!base){
      base = new Audio(src);
      base.preload = 'auto';
      sfxCache[src] = base;
    }
    const node = base.cloneNode(true);
    node.volume = volume==null ? 1 : volume;
    node.play().catch(()=>{});
  }catch(e){}
}
function playShootSfx(){ playSfx('disparo.mp3', 0.5); }
function playExplosionSfx(){ playSfx('explosion.mp3', 0.7); }
bgMusic.addEventListener('error', ()=>{
  const err = bgMusic.error;
  console.warn('CAGALA: no se pudo cargar Cagala.mp3', err ? 'code='+err.code : '');
});
let musicWanted = false;
function startMusic(){
  musicWanted = true;
  try{
    bgMusic.currentTime = 0;
    const p = bgMusic.play();
    if(p && p.catch) p.catch(()=>{ /* autoplay blocked, will retry on next interaction */ });
  }catch(e){}
}
// fallback: if playback was blocked, resume on the next tap/key anywhere
function retryMusicIfNeeded(){
  if(musicWanted && bgMusic.paused){
    bgMusic.play().catch(()=>{});
  }
}
window.addEventListener('keydown', retryMusicIfNeeded);
window.addEventListener('mousedown', retryMusicIfNeeded);
window.addEventListener('touchstart', retryMusicIfNeeded, {passive:true});

const pauseBtnEl = document.getElementById('pauseBtn');
function showPauseBtn(){ if(isTouch) pauseBtnEl.classList.remove('hidden'); }
function togglePause(){
  if(state==='playing'){
    state='paused';
    bgMusic.pause();
    pauseBtnEl.textContent='▶';
    ovContent.innerHTML = `
      <div class="bigpoop">⏸</div>
      <h1 style="font-size:38px;">PAUSADO</h1>
      <button class="playbtn" id="resumeBtn">REANUDAR</button>
    `;
    overlay.classList.remove('hidden');
    document.getElementById('resumeBtn').addEventListener('click', togglePause);
  } else if(state==='paused'){
    state='playing';
    if(musicWanted) bgMusic.play().catch(()=>{});
    pauseBtnEl.textContent='⏸';
    overlay.classList.add('hidden');
  }
}
pauseBtnEl.addEventListener('click', togglePause);
pauseBtnEl.addEventListener('touchstart', ev=>{ ev.preventDefault(); togglePause(); }, {passive:false});

const fsBtnEl = document.getElementById('fsBtn');
function showFsBtn(){ if(isTouch) fsBtnEl.classList.remove('hidden'); }
fsBtnEl.addEventListener('click', ()=>requestGameFullscreen());
fsBtnEl.addEventListener('touchstart', ev=>{ ev.preventDefault(); requestGameFullscreen(); }, {passive:false});

const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints>0;
if(isTouch) wrapEl.classList.add('touch-controls');

const SIDE_PANEL_W = 78; // debe coincidir con el ancho de .sidePanel en styles.css
function resize(){
  const stage = document.getElementById('stage');
  // en táctil reservamos el ancho de los paneles laterales para que el
  // canvas NUNCA quede tapado por los controles, aunque sobre espacio café
  const reserved = isTouch ? (SIDE_PANEL_W+14)*2 : 0;
  const maxW = window.innerWidth - 20 - reserved;
  const maxH = window.innerHeight - 20;
  const scale = Math.min(maxW / W, maxH / H, 1.6);
  stage.style.width = (W*scale)+'px';
  stage.style.height = (H*scale)+'px';
  cv.style.width = (W*scale)+'px';
  cv.style.height = (H*scale)+'px';
}
window.addEventListener('resize', resize);
resize();

function requestGameFullscreen(){
  if(!isTouch) return;
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen;
  if(!req) return;
  try{
    const p = req.call(el);
    if(p && p.catch) p.catch(()=>{ /* el navegador lo bloqueó, seguimos sin fullscreen */ });
  }catch(e){ /* algunos navegadores viejos lanzan en vez de rechazar la promesa */ }
}

function checkOrientation(){
  if(!isTouch) return;
  const portrait = window.innerHeight > window.innerWidth;
  rotateMsg.classList.toggle('force-show', portrait);
  wrapEl.classList.toggle('force-hide', portrait);
  if(!portrait) resize();
}
window.addEventListener('resize', checkOrientation);
window.addEventListener('orientationchange', checkOrientation);
checkOrientation();

/* ============================ INPUT ============================ */
const keys = {};
let fireHeld=false, moveLeft=false, moveRight=false;

window.addEventListener('keydown', e=>{
  keys[e.code]=true;
  if(['Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code)) e.preventDefault();
  if(e.code==='Space') fireHeld=true;
  if(e.code==='KeyE'||e.code==='ShiftLeft') tryUltimate();
  if(e.code==='KeyP'||e.code==='Escape'){ togglePause(); }
  if(e.code==='Enter'){ if(state!=='playing') handleStartInput(); }
});
window.addEventListener('keyup', e=>{ keys[e.code]=false; if(e.code==='Space') fireHeld=false; });

function bindHold(el, onDown, onUp){
  if(!el) return;
  el.addEventListener('touchstart', ev=>{ev.preventDefault();onDown();},{passive:false});
  el.addEventListener('touchend', ev=>{ev.preventDefault();onUp();},{passive:false});
  el.addEventListener('mousedown', ()=>{onDown();});
  window.addEventListener('mouseup', ()=>{onUp();});
}
bindHold(document.getElementById('btnLeft'), ()=>moveLeft=true, ()=>moveLeft=false);
bindHold(document.getElementById('btnRight'), ()=>moveRight=true, ()=>moveRight=false);
bindHold(document.getElementById('shootBtn'), ()=>fireHeld=true, ()=>fireHeld=false);
const ultEl = document.getElementById('ultBtn');
if(ultEl){
  ultEl.addEventListener('touchstart', ev=>{ev.preventDefault();tryUltimate();});
  ultEl.addEventListener('mousedown', ()=>tryUltimate());
}
overlay.addEventListener('touchstart', ev=>{
  if(state==='menu' || state==='gameover'){ ev.preventDefault(); requestGameFullscreen(); handleStartInput(); }
  // en 'paused' NO interceptamos: dejamos que el toque llegue de forma normal
  // al botón REANUDAR, que tiene su propio listener de click.
},{passive:false});
overlay.addEventListener('mousedown', ()=>{
  if(state==='menu' || state==='gameover'){ requestGameFullscreen(); handleStartInput(); }
});

/* ============================ STATE ============================ */
let state='menu';
let score=0, lives=3, world=1, wave=1, isBossWave=false;
const WAVES_PER_WORLD=3;
const MAX_LIVES=3;

// jefes disponibles, rotan cada mundo
const BOSS_TYPES=['beetle','wasp','spider'];
const BOSS_NAMES={beetle:'EL ESCARABAJO GIGANTE', wasp:'LA AVISPA REINA', spider:'LA ARAÑA'};

// combo / racha de puntaje
let comboCount=0, comboTimer=0;
const COMBO_WINDOW=1.8;

// vida extra por puntaje
let nextLifeScore=20000;
const LIFE_SCORE_STEP=20000;

// bonus de oleada perfecta (sin recibir daño)
let waveHitTaken=false;

// modificador aleatorio de la oleada actual
let currentModifier='normal';
const MODIFIERS=['normal','veloz','doble','blindado'];

// campo de enlentecimiento sobre TODOS los enemigos (power-up "lento")
let enemySlowT=0;

let player=null, bullets=[], enemies=[], enemyBullets=[], powerUps=[], particles=[], popups=[], worms=[];
let poopMeter=0;
const POOP_MAX=100;
let waveTransitionTimer=0;
let shakeTime=0, shakeMag=0;
let hitFlash=0;
let wormTimer=3;

function difficultyFactor(){
  // sube gradualmente con el mundo, tope en x1.7
  return Math.min(1.7, 1 + (world-1)*0.09);
}

function comboMultiplier(n){
  if(n>=10) return 4;
  if(n>=6) return 3;
  if(n>=3) return 2;
  return 1;
}

function awardKillScore(basePts, x, y){
  comboCount++; comboTimer=COMBO_WINDOW;
  const mult=comboMultiplier(comboCount);
  const pts=Math.round(basePts*mult);
  score+=pts;
  spawnPopup(x,y-10, '+'+pts+(mult>1?' x'+mult:''), mult>1?'#5da8ff':'#fff8e0');
  checkExtraLife();
}

function checkExtraLife(){
  while(score>=nextLifeScore){
    if(lives<MAX_LIVES){
      lives++;
      spawnPopup(player? player.x:W/2, player? player.y-60:80, '¡1UP!', '#f4c430');
      screenShake(6,0.3);
    }
    nextLifeScore+=LIFE_SCORE_STEP;
  }
}

function pickPowerUpType(){
  // el peso del corazón se calcula para que, EL DÍA QUE CAE UN POWER-UP,
  // la probabilidad de que sea corazón sea ~10% con 2 vidas y ~65% con 1 vida
  const table=[
    {type:'triple', w:26},
    {type:'spicy', w:26},
    {type:'shield', w:14},
    {type:'laser', w:12},
    {type:'slow', w:12},
    {type:'magnet', w:10},
    {type:'heart', w: lives<=1 ? 186 : (lives===2 ? 11 : 0)},
  ];
  const total=table.reduce((s,t)=>s+t.w,0);
  let r=Math.random()*total;
  for(const t of table){ if(r<t.w) return t.type; r-=t.w; }
  return 'triple';
}

function rand(a,b){return a+Math.random()*(b-a);}
function dist2(x1,y1,x2,y2){const dx=x1-x2,dy=y1-y2;return dx*dx+dy*dy;}

function resetGame(){
  score=0; lives=3; world=1; wave=1; poopMeter=0;
  nextLifeScore=LIFE_SCORE_STEP; comboCount=0; comboTimer=0; enemySlowT=0;
  player = { x:W/2, y:H-70, w:34, h:30, speed:280, cooldown:0, fireRate:0.28,
    triple:0, spicy:0, invuln:0, dead:false, legPhase:0,
    shield:0, laserT:0, magnetT:0, webSlowT:0 };
  bullets=[]; enemies=[]; enemyBullets=[]; powerUps=[]; particles=[]; popups=[]; worms=[];
  buildWave();
}

function buildWave(){
  enemies=[]; enemyBullets=[]; bullets=[]; powerUps=[]; worms=[];
  waveTransitionTimer=0;
  wormTimer = rand(3,5);
  waveHitTaken=false;
  isBossWave = (wave > WAVES_PER_WORLD);
  if(isBossWave){
    currentModifier='normal';
    enemySlowT=0; // el poder de "enemigos lentos" no pasa a la pelea de jefe
    spawnBoss();
  } else {
    currentModifier = pickModifier();
    spawnFormation();
    if(currentModifier!=='normal') announceModifier(currentModifier);
  }
}

function pickModifier(){
  if(world<=1) return 'normal'; // el mundo 1 siempre es normal, para no golpear tan pronto
  const specialChance = Math.min(0.6, 0.12 + world*0.05);
  if(Math.random()>=specialChance) return 'normal';
  const specials = MODIFIERS.filter(m=>m!=='normal');
  return specials[Math.floor(Math.random()*specials.length)];
}

function announceModifier(mod){
  const labels = { veloz:'¡OLEADA VELOZ!', doble:'¡DISPARO DOBLE!', blindado:'¡OLEADA BLINDADA!' };
  const colors = { veloz:'#5da8ff', doble:'#e0483e', blindado:'#c9b79c' };
  spawnPopup(W/2, 100, labels[mod]||'', colors[mod]||'#fff8e0');
}

function spawnFormation(){
  const rows = Math.min(2+Math.floor((world-1)/1), 3);
  const cols = Math.min(7+world, 12);
  const spacingX = Math.min(64, (W-160)/cols);
  const startX = W/2 - (cols-1)*spacingX/2;
  const startY = 50;
  const spacingY = 40;
  const types = ['fly1','fly2','fly3'];
  const armored = currentModifier==='blindado';
  for(let r=0;r<rows;r++){
    for(let c=0;c<cols;c++){
      const fx = startX + c*spacingX;
      const fy = startY + r*spacingY;
      const type = types[Math.min(r, types.length-1)];
      let hp = type==='fly3' ? 2 : 1;
      if(armored) hp+=1;
      const entryDelay = (r*cols + c)*0.06;
      enemies.push({
        kind:'fly', type, hp, maxHp:hp,
        formationX:fx, formationY:fy,
        x: (c%2===0? -40 : W+40), y: -60 - r*20,
        entryT:0, entryDelay, entered:false,
        diving:false, diveT:0,
        wingPhase:Math.random()*10,
        r:14,
        shootCd: (1+Math.random()*2)/difficultyFactor()
      });
    }
  }
}

function spawnBoss(){
  const type = BOSS_TYPES[(world-1)%BOSS_TYPES.length];
  const baseHp = Math.round((40 + (world-1)*20) * (1+(world-1)*0.03));
  const e = {
    kind:'boss', type, x:W/2, y:-120, targetY:120, w:120, h:90,
    hp: baseHp, maxHp: baseHp,
    dir:1, speed:70, shootCd:1.4, phase:1, entering:true, legPhase:0
  };
  if(type==='wasp'){ e.targetY=110; e.speed=110; e.zigT=0; e.summonCd=rand(4,5.5); }
  if(type==='spider'){ e.targetY=130; e.speed=50; e.webCd=rand(2.5,3.5); e.swayT=0; }
  enemies.push(e);
}

function summonBees(e){
  for(let i=0;i<2;i++){
    const side = i===0?-1:1;
    enemies.push({
      kind:'fly', type:'fly2', hp:1, maxHp:1,
      formationX:e.x+side*70, formationY:e.y+90,
      x:e.x+side*70, y:e.y+50,
      entryT:0, entryDelay:0, entered:true,
      diving:false, diveT:0, wingPhase:Math.random()*10, r:14,
      shootCd:(1+Math.random()*2)/difficultyFactor()
    });
  }
}

function spawnWorm(side){
  const fromLeft = side==='left';
  const p0 = { x: fromLeft ? -50 : W+50, y: rand(H*0.14,H*0.22) };
  const p1 = { x: W/2 + (fromLeft?-1:1)*rand(40,120), y: H*0.34 };
  const p2 = { x: W/2 + (fromLeft?1:-1)*rand(10,60), y: H*0.5 };
  worms.push({ p0,p1,p2,u:0,duration:rand(5.5,7), hp:5, maxHp:5, numSegs:8, segGap:0.05, segR:15, exploded:false });
}
function spawnWormPair(){ spawnWorm('left'); spawnWorm('right'); }

function bez(p0,p1,p2,t){
  const u=1-t;
  return { x:u*u*p0.x+2*u*t*p1.x+t*t*p2.x, y:u*u*p0.y+2*u*t*p1.y+t*t*p2.y };
}
function wormSegPositions(w){
  const pts=[];
  for(let i=0;i<w.numSegs;i++){
    const t = Math.max(0, Math.min(1, w.u - i*w.segGap));
    pts.push(bez(w.p0,w.p1,w.p2,t));
  }
  return pts;
}

function spawnParticles(x,y,color,n,speed){
  for(let i=0;i<n;i++){
    const a = Math.random()*Math.PI*2;
    const s = rand(speed*0.3, speed);
    particles.push({x,y,vx:Math.cos(a)*s, vy:Math.sin(a)*s, life:rand(0.3,0.7), maxLife:0.7, color, size:rand(2,5)});
  }
}
function spawnPopup(x,y,text,color){ popups.push({x,y,text,color,life:0.8,vy:-40}); }
function screenShake(mag,time){ shakeMag=mag; shakeTime=time; }

function tryUltimate(){
  if(state!=='playing') return;
  if(poopMeter>=POOP_MAX){
    poopMeter=0;
    screenShake(10,0.4);
    spawnPopup(player.x, player.y-40, '¡MIERDOTA GIGANTE!', '#f4c430');
    bullets.push({
      x:player.x, y:player.y-30, vx:0, vy:-320,
      dmg:20, spicy:false, pierce:true, mega:true,
      r:48, rot:0, hitSet:new Set(), trailT:0
    });
    spawnParticles(player.x, player.y-30, '#8b5a2b', 40, 320);
  }
}

/* ============================ LOOP ============================ */
let lastT=0;
function loop(t){
  const dt = Math.min((t-lastT)/1000, 0.033) || 0;
  lastT=t;
  update(dt);
  render(dt);
  requestAnimationFrame(loop);
}

function update(dt){
  if(state==='paused') return;
  if(shakeTime>0) shakeTime-=dt;
  if(hitFlash>0) hitFlash-=dt;
  for(const p of particles){ p.x+=p.vx*dt; p.y+=p.vy*dt; p.vy+=400*dt; p.life-=dt; }
  particles = particles.filter(p=>p.life>0);
  for(const p of popups){ p.y+=p.vy*dt; p.life-=dt; }
  popups = popups.filter(p=>p.life>0);

  if(state!=='playing') return;

  if(enemySlowT>0) enemySlowT-=dt;

  updatePlayer(dt);
  updateEnemies(dt);
  updateWorms(dt);
  updateBullets(dt);
  updatePowerUps(dt);
  checkWaveClear(dt);
}

function updatePlayer(dt){
  if(player.dead) return;
  const left = keys['ArrowLeft']||keys['KeyA']||moveLeft;
  const right = keys['ArrowRight']||keys['KeyD']||moveRight;
  const spd = player.speed * (player.webSlowT>0 ? 0.45 : 1);
  if(left) player.x -= spd*dt;
  if(right) player.x += spd*dt;
  player.x = Math.max(28, Math.min(W-28, player.x));
  player.legPhase += dt*(left||right?14:0);

  if(player.triple>0) player.triple-=dt;
  if(player.spicy>0) player.spicy-=dt;
  if(player.invuln>0) player.invuln-=dt;
  if(player.laserT>0) player.laserT-=dt;
  if(player.magnetT>0) player.magnetT-=dt;
  if(player.webSlowT>0) player.webSlowT-=dt;

  player.cooldown -= dt;
  const wantsFire = (fireHeld || keys['Space']) && canPlayerFire();
  const rate = player.spicy>0 ? player.fireRate*0.55 : player.fireRate;
  if(wantsFire && player.cooldown<=0){
    player.cooldown = rate;
    firePlayer();
  }
}

function firePlayer(){
  playShootSfx();
  const dmg = player.spicy>0 ? 2 : 1;
  const spicy = player.spicy>0;
  const pierce = player.laserT>0;
  if(player.triple>0){
    makeBullet(player.x, player.y-24, -520, -30, dmg, spicy, pierce);
    makeBullet(player.x, player.y-24, -520, 0, dmg, spicy, pierce);
    makeBullet(player.x, player.y-24, -520, 30, dmg, spicy, pierce);
  } else {
    makeBullet(player.x, player.y-24, -560, 0, dmg, spicy, pierce);
  }
}
function makeBullet(x,y,vy,vx,dmg,spicy,pierce){
  bullets.push({x,y,vx,vy,dmg,spicy,pierce,r:9,rot:0, hitSet: pierce ? new Set() : null});
}

function canPlayerFire(){
  if(isBossWave){
    const boss = enemies.find(e=>e.kind==='boss');
    return boss ? !boss.entering : true;
  }
  return enemies.every(e=>e.entered);
}

function updateEnemies(dt){
  const edt = enemySlowT>0 ? dt*0.35 : dt;
  let divingCount=0;
  for(const e of enemies) if(e.diving) divingCount++;
  const formationReady = enemies.every(e=> e.kind!=='fly' || e.entered);
  for(const e of enemies){
    if(e.kind==='fly') updateFly(e,dt,edt,divingCount,formationReady);
    else if(e.kind==='boss') updateBoss(e,edt);
  }
  for(const e of enemies){
    if(e.hp<=0 && !e.exploded){ e.exploded=true; onEnemyKilled(e); }
  }
  enemies = enemies.filter(e=> !(e.hp<=0));
}

function updateFly(e,dt,edt,divingCount,formationReady){
  e.wingPhase += dt*18;
  if(!e.entered){
    e.entryDelay -= edt;
    if(e.entryDelay<=0){
      const dx=e.formationX-e.x, dy=e.formationY-e.y;
      const d=Math.sqrt(dx*dx+dy*dy);
      const spd=260;
      if(d<6){ e.x=e.formationX; e.y=e.formationY; e.entered=true; }
      else { e.x+=dx/d*spd*edt; e.y+=dy/d*spd*edt; }
    }
    return;
  }
  if(e.diving){
    e.diveT += edt/e.diveDuration;
    if(e.diveT>=1){ e.diving=false; e.x=e.formationX; e.y=e.formationY; }
    else {
      const t=e.diveT;
      const p0={x:e.diveStartX,y:e.diveStartY};
      const p1={x:e.diveCP1X,y:e.diveCP1Y};
      const p2={x:e.diveCP2X,y:e.diveCP2Y};
      const p3={x:e.formationX,y:e.formationY-40};
      const u=1-t;
      e.x = u*u*u*p0.x + 3*u*u*t*p1.x + 3*u*t*t*p2.x + t*t*t*p3.x;
      e.y = u*u*u*p0.y + 3*u*u*t*p1.y + 3*u*t*t*p2.y + t*t*t*p3.y;
      if(!e.diveShotDone && t>0.42){
        e.diveShotDone=true;
        fireEnemyShot(e);
        if(currentModifier==='doble') fireEnemyShot(e, 0.28);
      }
    }
  } else {
    const sway = Math.sin((performance.now()/1000) + e.formationX*0.05) * 10;
    e.x = e.formationX + sway;
    e.y = e.formationY;
    e.shootCd -= edt;
    const diveChance = 0.0025*difficultyFactor();
    if(formationReady && divingCount<2 && Math.random()<diveChance){
      e.diving=true; e.diveT=0; e.diveShotDone=false;
      e.diveDuration = rand(2.2,3.0)/(currentModifier==='veloz'?1.5:1);
      e.diveStartX=e.x; e.diveStartY=e.y;
      e.diveCP1X = e.x + rand(-90,90); e.diveCP1Y = H*0.35;
      e.diveCP2X = player.x + rand(-60,60); e.diveCP2Y = H*0.82;
    }
  }
}

function fireEnemyShot(e, spreadOffset){
  const dx=player.x-e.x, dy=player.y-e.y;
  const d=Math.sqrt(dx*dx+dy*dy)||1;
  const spd=220;
  let vx=dx/d*spd, vy=dy/d*spd;
  if(spreadOffset){
    const ang = Math.atan2(dy,dx)+spreadOffset;
    vx=Math.cos(ang)*spd; vy=Math.sin(ang)*spd;
  }
  enemyBullets.push({x:e.x,y:e.y,vx,vy,r:7});
}

function updateBoss(e,dt){
  e.legPhase += dt*8;
  if(e.entering){
    e.y += 60*dt;
    if(e.y>=e.targetY){ e.y=e.targetY; e.entering=false; }
    return;
  }
  e.phase = e.hp<=e.maxHp*0.5 ? 2 : 1;
  if(e.type==='wasp') updateWaspBoss(e,dt);
  else if(e.type==='spider') updateSpiderBoss(e,dt);
  else updateBeetleBoss(e,dt);
}

function updateBeetleBoss(e,dt){
  e.x += e.dir*e.speed*dt;
  if(e.x<70){e.x=70;e.dir=1;}
  if(e.x>W-70){e.x=W-70;e.dir=-1;}
  if(e.phase===2 && e.speed<130) e.speed=130;
  e.shootCd -= dt;
  if(e.shootCd<=0){
    const n = e.phase===2 ? 4 : 3;
    e.shootCd = (e.phase===2 ? rand(0.6,0.9) : rand(0.9,1.4)) / difficultyFactor();
    for(let i=0;i<n;i++){
      const spread=(i-(n-1)/2)*0.32;
      const dx=player.x-e.x, dy=player.y-e.y;
      const ang=Math.atan2(dy,dx)+spread;
      const spd = e.phase===2?230:200;
      enemyBullets.push({x:e.x,y:e.y+30,vx:Math.cos(ang)*spd,vy:Math.sin(ang)*spd,r:8});
    }
  }
}

function updateWaspBoss(e,dt){
  e.zigT=(e.zigT||0)+dt;
  e.x = W/2 + Math.sin(e.zigT*1.6)*(W/2-90);
  e.y = e.targetY + Math.sin(e.zigT*2.4)*14;
  e.summonCd -= dt;
  if(e.summonCd<=0){
    summonBees(e);
    e.summonCd = (e.phase===2 ? rand(2.2,3.2) : rand(4,5.5)) / difficultyFactor();
  }
  if(e.phase===2){
    e.shootCd -= dt;
    if(e.shootCd<=0){
      e.shootCd = rand(1.0,1.5);
      const dx=player.x-e.x, dy=player.y-e.y; const d=Math.sqrt(dx*dx+dy*dy)||1;
      enemyBullets.push({x:e.x,y:e.y+20,vx:dx/d*210,vy:dy/d*210,r:7});
    }
  }
}

function updateSpiderBoss(e,dt){
  e.swayT=(e.swayT||0)+dt;
  e.x = W/2 + Math.sin(e.swayT*0.8)*60;
  e.shootCd -= dt;
  e.webCd -= dt;
  if(e.shootCd<=0){
    e.shootCd = (e.phase===2 ? rand(0.8,1.1) : rand(1.2,1.7)) / difficultyFactor();
    const dx=player.x-e.x, dy=player.y-e.y; const d=Math.sqrt(dx*dx+dy*dy)||1;
    enemyBullets.push({x:e.x,y:e.y+30,vx:dx/d*190,vy:dy/d*190,r:7});
  }
  if(e.webCd<=0){
    e.webCd = e.phase===2 ? rand(2.0,2.8) : rand(3.0,4.0);
    const dx=player.x-e.x, dy=player.y-e.y; const d=Math.sqrt(dx*dx+dy*dy)||1;
    enemyBullets.push({x:e.x,y:e.y+30,vx:dx/d*150,vy:dy/d*150,r:9,web:true});
  }
}

function onEnemyKilled(e){
  playExplosionSfx();
  const basePts = e.kind==='boss' ? 500 : (e.type==='fly3'?30:15);
  spawnParticles(e.x,e.y, e.kind==='boss'?'#6b4423':'#3a3a3a', e.kind==='boss'?60:14, e.kind==='boss'?260:160);
  poopMeter = Math.min(POOP_MAX, poopMeter + (e.kind==='boss'?0:6));
  if(e.kind==='boss'){
    score += basePts;
    spawnPopup(e.x,e.y-10,'+'+basePts, '#fff8e0');
    checkExtraLife();
    screenShake(14,0.6);
    spawnPopup(e.x, e.y-50, '¡DERROTADO!', '#f4c430');
  } else {
    awardKillScore(basePts, e.x, e.y);
    const dropChance = lives<=1 ? 0.16 : 0.11;
    if(Math.random()<dropChance){
      powerUps.push({x:e.x,y:e.y, vy:90, type: pickPowerUpType()});
    }
  }
}

function updateWorms(dt){
  if(!isBossWave){
    wormTimer -= dt;
    if(wormTimer<=0){
      if(Math.random()<0.35) spawnWormPair();
      else spawnWorm(Math.random()<0.5?'left':'right');
      wormTimer = rand(6,9);
    }
  }
  for(const w of worms) w.u += dt/w.duration;
  worms = worms.filter(w=> w.u<1 && w.hp>0);
}

function updateBullets(dt){
  for(const b of bullets){
    b.y += b.vy*dt; b.x += b.vx*dt; b.rot+=dt*6;
    if(b.mega){
      b.trailT = (b.trailT||0) - dt;
      if(b.trailT<=0){ b.trailT=0.03; spawnParticles(b.x,b.y+22,'#6b4423',3,60); }
    }
  }
  bullets = bullets.filter(b=>b.y>-30 && b.x>-30 && b.x<W+30);

  for(const b of enemyBullets){ b.x+=b.vx*dt; b.y+=b.vy*dt; }
  enemyBullets = enemyBullets.filter(b=>b.y<H+30 && b.y>-30 && b.x>-30 && b.x<W+30);

  // player bullets vs flies/boss
  for(const b of bullets){
    for(const e of enemies){
      if(e.hp<=0) continue;
      if(b.pierce && b.hitSet.has(e)) continue;
      const rad = (e.kind==='boss'? 55 : e.r+7) + (b.mega ? 30 : 0);
      if(dist2(b.x,b.y,e.x,e.y) < rad*rad){
        e.hp -= b.dmg;
        spawnParticles(b.x,b.y,'#5e3a1a',6,120);
        if(e.kind==='boss') spawnPopup(e.x,e.y-40,'-'+b.dmg,'#ffe08a');
        if(b.pierce){ b.hitSet.add(e); } else { b.hit=true; break; }
      }
    }
  }
  bullets = bullets.filter(b=>!b.hit);

  // player bullets vs worms
  for(const w of worms){
    if(w.hp<=0) continue;
    const pts = wormSegPositions(w);
    for(const b of bullets){
      if(!b.pierce && b.hit) continue;
      if(b.pierce && b.hitSet.has(w)) continue;
      let segHit=false;
      for(const pt of pts){
        const segRad = w.segR+7+(b.mega?30:0);
        if(dist2(b.x,b.y,pt.x,pt.y) < segRad*segRad){
          if(b.pierce) b.hitSet.add(w); else b.hit=true;
          w.hp--;
          spawnParticles(pt.x,pt.y,'#6b4423',10,140);
          if(w.hp<=0 && !w.exploded){
            w.exploded=true;
            playExplosionSfx();
            poopMeter=Math.min(POOP_MAX,poopMeter+10);
            awardKillScore(100, pt.x, pt.y);
            spawnParticles(pt.x,pt.y,'#4a2e17',40,260);
            screenShake(6,0.3);
          } else {
            spawnPopup(pt.x,pt.y-10,'-1','#ffe08a');
          }
          segHit=true;
          break;
        }
      }
      if(segHit && !b.pierce) break;
    }
  }
  bullets = bullets.filter(b=>!b.hit);

  // enemy bullets / flies / worms vs player
  if(player.invuln<=0 && !player.dead){
    for(const b of enemyBullets){
      if(dist2(b.x,b.y,player.x,player.y-14) < 28*28){
        b.hit=true;
        if(b.web) player.webSlowT=2.5;
        hitPlayer();
        break;
      }
    }
    enemyBullets = enemyBullets.filter(b=>!b.hit);

    for(const e of enemies){
      if(e.kind==='fly' && e.diving){
        if(dist2(e.x,e.y,player.x,player.y-14) < 28*28){ e.hp=0; hitPlayer(); }
      }
      if(e.kind==='boss'){
        if(dist2(e.x,e.y+40,player.x,player.y-14) < 60*60){ hitPlayer(); }
      }
    }
    for(const w of worms){
      if(w.hp<=0) continue;
      const pts = wormSegPositions(w);
      for(const pt of pts){
        if(dist2(pt.x,pt.y,player.x,player.y-14) < 26*26){ hitPlayer(); break; }
      }
    }
  }
}

function hitPlayer(){
  if(player.shield>0){
    player.shield--;
    player.invuln=0.8;
    spawnPopup(player.x,player.y-40,'¡ESCUDO ROTO!','#7ac142');
    spawnParticles(player.x,player.y-14,'#7ac142',16,180);
    screenShake(4,0.2);
    return;
  }
  lives--;
  waveHitTaken=true;
  comboCount=0; comboTimer=0;
  player.invuln = lives<=1 ? 2.2 : 1.6;
  screenShake(8,0.35);
  hitFlash=0.35;
  spawnParticles(player.x,player.y-14,'#e0483e',20,220);
  if(lives<=0){ player.dead=true; endGame(); }
}

function updatePowerUps(dt){
  for(const p of powerUps){
    if(player.magnetT>0 && dist2(p.x,p.y,player.x,player.y)<160*160){
      const dx=player.x-p.x, dy=player.y-p.y; const d=Math.sqrt(dx*dx+dy*dy)||1;
      p.x += dx/d*260*dt; p.y += dy/d*260*dt;
    } else {
      p.y += p.vy*dt;
    }
  }
  powerUps = powerUps.filter(p=>{
    if(p.y>H+20) return false;
    if(dist2(p.x,p.y,player.x,player.y-10) < 30*30){
      applyPowerUp(p.type);
      spawnParticles(p.x,p.y,'#f4c430',16,150);
      return false;
    }
    return true;
  });
}

function applyPowerUp(type){
  if(type==='triple'){ player.triple=9; spawnPopup(player.x,player.y-40,'¡TRIPLE!','#5da8ff'); }
  else if(type==='spicy'){ player.spicy=8; spawnPopup(player.x,player.y-40,'¡PICANTE!','#e0483e'); }
  else if(type==='shield'){ player.shield=Math.min(2,(player.shield||0)+1); spawnPopup(player.x,player.y-40,'¡ESCUDO!','#7ac142'); }
  else if(type==='laser'){ player.laserT=8; spawnPopup(player.x,player.y-40,'¡LÁSER!','#5da8ff'); }
  else if(type==='slow'){ enemySlowT=40; spawnPopup(player.x,player.y-40,'¡ENEMIGOS LENTOS!','#c9b79c'); }
  else if(type==='magnet'){ player.magnetT=10; spawnPopup(player.x,player.y-40,'¡IMÁN!','#f4c430'); }
  else if(type==='heart'){ lives=Math.min(MAX_LIVES,lives+1); spawnPopup(player.x,player.y-40,'+1 VIDA','#e0483e'); }
}

function checkWaveClear(dt){
  if(comboTimer>0){ comboTimer-=dt; if(comboTimer<=0) comboCount=0; }
  if(enemies.length===0){
    waveTransitionTimer += dt;
    if(waveTransitionTimer>1.0){
      if(isBossWave){
        const defeatedName = BOSS_NAMES[BOSS_TYPES[(world-1)%BOSS_TYPES.length]];
        spawnPopup(W/2, H/2-40, '¡MUNDO '+world+' SUPERADO!', '#f4c430');
        world++; wave=1;
        buildWave();
        return;
      }
      if(!waveHitTaken){
        const bonus = 200*world;
        score += bonus;
        spawnPopup(W/2, 90, '¡OLEADA PERFECTA! +'+bonus, '#7ac142');
        checkExtraLife();
      }
      wave++;
      buildWave();
    }
  }
}

/* ============================ RENDER ============================ */
function render(dt){
  ctx.save();
  if(shakeTime>0) ctx.translate(rand(-shakeMag,shakeMag), rand(-shakeMag,shakeMag));
  drawBackground();
  if(state==='playing' || state==='paused'){
    drawPowerUps();
    drawBullets();
    drawWorms();
    drawEnemies();
    drawPlayer();
    drawParticles();
    drawPopups();
    drawHUD();
    if(hitFlash>0){
      ctx.save();
      ctx.globalAlpha = Math.min(0.5, hitFlash/0.35*0.5);
      const vg = ctx.createRadialGradient(W/2,H/2,H*0.25,W/2,H/2,H*0.75);
      vg.addColorStop(0,'rgba(224,72,62,0)');
      vg.addColorStop(1,'rgba(224,72,62,0.9)');
      ctx.fillStyle=vg;
      ctx.fillRect(0,0,W,H);
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawBackground(){
  const skyBottom = H*0.17;
  const g = ctx.createLinearGradient(0,0,0,skyBottom);
  g.addColorStop(0,'#6ec6f2'); g.addColorStop(1,'#a8e0f7');
  ctx.fillStyle=g; ctx.fillRect(0,0,W,skyBottom);

  ctx.save();
  ctx.globalAlpha=0.95; ctx.fillStyle='#ffe27a';
  ctx.beginPath(); ctx.arc(W-90,44,34,0,Math.PI*2); ctx.fill();
  ctx.globalAlpha=0.35;
  ctx.beginPath(); ctx.arc(W-90,44,50,0,Math.PI*2); ctx.fill();
  ctx.restore();

  drawCloud(W*0.14, 30, 1);
  drawCloud(W*0.34, 22, 0.75);

  ctx.fillStyle='#3f8f34';
  ctx.beginPath();
  ctx.arc(W-30,skyBottom+6,34,0,Math.PI*2);
  ctx.arc(W-70,skyBottom+14,28,0,Math.PI*2);
  ctx.arc(W-10,skyBottom+18,26,0,Math.PI*2);
  ctx.fill();
  ctx.fillStyle='#4fa640';
  ctx.beginPath();
  ctx.arc(W-40,skyBottom,26,0,Math.PI*2);
  ctx.arc(W-75,skyBottom+6,20,0,Math.PI*2);
  ctx.fill();

  const grassTop = H*0.87;
  const clothTop = skyBottom;
  const clothBottom = grassTop;
  ctx.fillStyle='#efe3c4';
  ctx.fillRect(0,clothTop,W,clothBottom-clothTop);
  const sq=34;
  for(let y=clothTop; y<clothBottom; y+=sq){
    const row = Math.round((y-clothTop)/sq);
    for(let x=0; x<W; x+=sq){
      const col = Math.round(x/sq);
      if((row+col)%2===0){
        ctx.fillStyle='#e0605a';
        ctx.fillRect(x,y,sq,Math.min(sq,clothBottom-y));
      }
    }
  }
  ctx.strokeStyle='rgba(255,255,255,0.25)'; ctx.lineWidth=1;
  for(let x=0;x<=W;x+=sq){ ctx.beginPath(); ctx.moveTo(x,clothTop); ctx.lineTo(x,clothBottom); ctx.stroke(); }

  const gg = ctx.createLinearGradient(0,grassTop,0,H);
  gg.addColorStop(0,'#5cb047'); gg.addColorStop(1,'#3f8f34');
  ctx.fillStyle=gg; ctx.fillRect(0,grassTop,W,H-grassTop);
  ctx.fillStyle='#efe3c4'; ctx.fillRect(0,grassTop-4,W,4);
  ctx.strokeStyle='#2f7326'; ctx.lineWidth=2; ctx.lineCap='round';
  for(let x=6;x<W;x+=22){
    const h=6+((x*13)%7);
    ctx.beginPath(); ctx.moveTo(x,H-2); ctx.lineTo(x-3,H-2-h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x,H-2); ctx.lineTo(x+3,H-2-h); ctx.stroke();
  }

  drawApple(46, grassTop-6);
  drawJuiceBox(98, grassTop-2);
}

function drawCloud(x,y,scale){
  ctx.save(); ctx.translate(x,y); ctx.scale(scale,scale);
  ctx.fillStyle='rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.arc(0,0,14,0,Math.PI*2); ctx.arc(16,-6,16,0,Math.PI*2);
  ctx.arc(32,0,13,0,Math.PI*2); ctx.arc(16,7,15,0,Math.PI*2);
  ctx.fill(); ctx.restore();
}

function drawApple(x,y){
  ctx.save(); ctx.translate(x,y);
  ctx.fillStyle='#3f8f34';
  ctx.beginPath(); ctx.ellipse(6,-72,5,10,0.5,0,Math.PI*2); ctx.fill();
  ctx.strokeStyle='#5a3a1e'; ctx.lineWidth=3;
  ctx.beginPath(); ctx.moveTo(0,-62); ctx.quadraticCurveTo(4,-72,2,-80); ctx.stroke();
  ctx.fillStyle='#d8352c';
  ctx.beginPath(); ctx.ellipse(0,-38,30,32,0,0,Math.PI*2); ctx.fill();
  ctx.strokeStyle='#8a1f1a'; ctx.lineWidth=2.5; ctx.stroke();
  ctx.fillStyle='rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.ellipse(-11,-50,7,12,0.4,0,Math.PI*2); ctx.fill();
  ctx.restore();
}

function drawJuiceBox(x,y){
  ctx.save(); ctx.translate(x,y);
  ctx.fillStyle='#f4c430'; ctx.fillRect(-22,-70,44,64);
  ctx.strokeStyle='#8a6a1a'; ctx.lineWidth=2.5; ctx.strokeRect(-22,-70,44,64);
  ctx.fillStyle='#fff'; ctx.fillRect(-19,-52,38,18);
  ctx.fillStyle='#2b6fb0'; ctx.font='bold 12px Trebuchet MS'; ctx.textAlign='center';
  ctx.fillText('JUICE',0,-40);
  ctx.fillStyle='#d8352c';
  ctx.beginPath(); ctx.arc(0,-20,10,0,Math.PI*2); ctx.fill();
  ctx.strokeStyle='#8a1f1a'; ctx.lineWidth=1.5; ctx.stroke();
  ctx.strokeStyle='#7fc7e8'; ctx.lineWidth=5; ctx.lineCap='round';
  ctx.beginPath(); ctx.moveTo(10,-70); ctx.lineTo(14,-88); ctx.lineTo(8,-94); ctx.stroke();
  ctx.textAlign='left';
  ctx.restore();
}

function roundRect(x,y,w,h,r){
  ctx.beginPath();
  ctx.moveTo(x+r,y);
  ctx.arcTo(x+w,y,x+w,y+h,r);
  ctx.arcTo(x+w,y+h,x,y+h,r);
  ctx.arcTo(x,y+h,x,y,r);
  ctx.arcTo(x,y,x+w,y,r);
  ctx.closePath();
}

function drawHUD(){
  ctx.save();
  ctx.font='bold 20px Trebuchet MS, sans-serif';
  ctx.textBaseline='top';
  ctx.lineWidth=4; ctx.strokeStyle='#2b1b12'; ctx.fillStyle='#fff8e0';
  const scoreStr='SCORE: '+String(score).padStart(6,'0');
  ctx.strokeText(scoreStr,10,8); ctx.fillText(scoreStr,10,8);

  let hx=10;
  for(let i=0;i<MAX_LIVES;i++){
    ctx.fillStyle = i<lives ? '#e0483e' : 'rgba(255,255,255,0.25)';
    ctx.font='20px sans-serif';
    ctx.fillText('❤', hx, 32);
    hx+=24;
  }

  if(comboCount>=3){
    const mult=comboMultiplier(comboCount);
    ctx.font='bold 14px Trebuchet MS'; ctx.fillStyle='#5da8ff';
    ctx.strokeStyle='#2b1b12'; ctx.lineWidth=3;
    ctx.strokeText('COMBO x'+mult, 10, 56);
    ctx.fillText('COMBO x'+mult, 10, 56);
  }

  ctx.font='bold 20px Trebuchet MS, sans-serif';
  const lvlStr = 'MUNDO '+world+'-'+(isBossWave?'B':wave);
  const wtxt = ctx.measureText(lvlStr).width;
  ctx.strokeStyle='#2b1b12'; ctx.fillStyle='#fff8e0';
  ctx.strokeText(lvlStr, W-wtxt-10, 8);
  ctx.fillText(lvlStr, W-wtxt-10, 8);

  const barW=110, barH=16, bx=W-barW-12, by=H-30;
  ctx.fillStyle='rgba(0,0,0,0.35)'; roundRect(bx-4,by-4,barW+8,barH+22,8); ctx.fill();
  ctx.fillStyle='#3a2413'; roundRect(bx,by,barW,barH,8); ctx.fill();
  const pct = poopMeter/POOP_MAX;
  const grad=ctx.createLinearGradient(bx,0,bx+barW,0);
  grad.addColorStop(0,'#c98a3a'); grad.addColorStop(1, pct>=1?'#f4c430':'#8b5a2b');
  ctx.fillStyle=grad; roundRect(bx,by,barW*pct,barH,8); ctx.fill();
  ctx.font='bold 11px Trebuchet MS'; ctx.fillStyle='#fff8e0'; ctx.textAlign='center';
  ctx.fillText(pct>=1?'¡PODER LISTO!':'PODER CAGADA', bx+barW/2, by+barH+4);
  ctx.textAlign='left'; ctx.font='18px sans-serif'; ctx.fillText('💩', bx-2, by-24);

  const boss = enemies.find(e=>e.kind==='boss');
  if(boss){
    const bw=W-60, bh=14, bbx=30, bby=52;
    ctx.fillStyle='rgba(0,0,0,0.4)'; roundRect(bbx-3,bby-3,bw+6,bh+6,7); ctx.fill();
    ctx.fillStyle='#3a1a10'; roundRect(bbx,bby,bw,bh,6); ctx.fill();
    const hp=Math.max(0,boss.hp/boss.maxHp);
    ctx.fillStyle= hp>0.4?'#7ac142':'#e0483e';
    roundRect(bbx,bby,bw*hp,bh,6); ctx.fill();
    ctx.font='bold 11px Trebuchet MS'; ctx.fillStyle='#fff8e0'; ctx.textAlign='center';
    ctx.fillText(BOSS_NAMES[boss.type]||'JEFE', W/2, bby-14);
    ctx.textAlign='left';
  }

  // iconos de power-ups activos
  let ix=W-14, iy=32;
  ctx.font='16px sans-serif'; ctx.textAlign='right';
  if(player.shield>0){ ctx.fillText('🍃x'+player.shield, ix, iy); iy+=20; }
  if(player.laserT>0){ ctx.fillText('⚡'+Math.ceil(player.laserT)+'s', ix, iy); iy+=20; }
  if(player.magnetT>0){ ctx.fillText('🧲'+Math.ceil(player.magnetT)+'s', ix, iy); iy+=20; }
  if(enemySlowT>0){ ctx.fillText('🐌'+Math.ceil(enemySlowT)+'s', ix, iy); iy+=20; }
  ctx.textAlign='left';
  ctx.restore();
}

function drawPlayer(){
  if(state!=='playing') return;
  ctx.save();
  ctx.translate(player.x, player.y);
  if(player.invuln>0 && Math.floor(player.invuln*14)%2===0){ ctx.restore(); return; }

  const OUT='#1a0f08';
  const legSwing = Math.sin(player.legPhase)*6;
  ctx.strokeStyle=OUT; ctx.lineWidth=2.6; ctx.lineCap='round';
  const legs = [[-9,10,-18+legSwing,21],[9,10,18-legSwing,21],[-8,3,-20-legSwing,9],[8,3,20+legSwing,9],[-7,-3,-19+legSwing,-9],[7,-3,19-legSwing,-9]];
  for(const [x1,y1,x2,y2] of legs){ ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke(); }

  ctx.fillStyle='#ea5232';
  ctx.beginPath(); ctx.ellipse(0,15,15,13,0,0,Math.PI*2); ctx.fill();
  ctx.lineWidth=3; ctx.strokeStyle=OUT; ctx.stroke();
  ctx.fillStyle='rgba(255,255,255,0.3)';
  ctx.beginPath(); ctx.ellipse(-6,8,4.5,7,0.3,0,Math.PI*2); ctx.fill();

  ctx.fillStyle='#f05c3c';
  ctx.beginPath(); ctx.ellipse(0,-1,8.5,7.5,0,0,Math.PI*2); ctx.fill();
  ctx.lineWidth=2.6; ctx.strokeStyle=OUT; ctx.stroke();

  ctx.fillStyle='#f05c3c';
  ctx.beginPath(); ctx.ellipse(0,-16,13.5,12.5,0,0,Math.PI*2); ctx.fill();
  ctx.lineWidth=3; ctx.strokeStyle=OUT; ctx.stroke();
  ctx.fillStyle='rgba(255,255,255,0.25)';
  ctx.beginPath(); ctx.ellipse(-5,-21,4,3.4,0.3,0,Math.PI*2); ctx.fill();

  ctx.strokeStyle=OUT; ctx.lineWidth=2.4;
  ctx.beginPath(); ctx.moveTo(-6,-25); ctx.quadraticCurveTo(-17,-35,-12,-43); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(6,-25); ctx.quadraticCurveTo(17,-35,12,-43); ctx.stroke();
  ctx.fillStyle=OUT;
  ctx.beginPath(); ctx.arc(-12,-43,2.6,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(12,-43,2.6,0,Math.PI*2); ctx.fill();

  ctx.fillStyle='#fff';
  ctx.beginPath(); ctx.ellipse(-6,-18,6.4,7.2,0,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(6,-18,6.4,7.2,0,0,Math.PI*2); ctx.fill();
  ctx.lineWidth=2; ctx.strokeStyle=OUT;
  ctx.beginPath(); ctx.ellipse(-6,-18,6.4,7.2,0,0,Math.PI*2); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(6,-18,6.4,7.2,0,0,Math.PI*2); ctx.stroke();
  ctx.fillStyle=OUT;
  ctx.beginPath(); ctx.arc(-5.3,-17,2.8,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(7.3,-17,2.8,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#fff';
  ctx.beginPath(); ctx.arc(-6.6,-19.2,1.1,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(6,-19.2,1.1,0,Math.PI*2); ctx.fill();

  ctx.strokeStyle=OUT; ctx.lineWidth=1.8; ctx.lineCap='round';
  ctx.beginPath(); ctx.moveTo(-11,-25); ctx.lineTo(-3,-24); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(11,-25); ctx.lineTo(3,-24); ctx.stroke();

  ctx.fillStyle=OUT;
  ctx.beginPath(); ctx.ellipse(0,-8,3.6,2.8,0,0,Math.PI*2); ctx.fill();

  if(player.spicy>0){ ctx.font='16px sans-serif'; ctx.fillText('🌶️',-30,-6); }
  if(player.triple>0){ ctx.font='bold 12px Trebuchet MS'; ctx.fillStyle='#5da8ff'; ctx.fillText('x3', 18,-32); }
  if(player.shield>0){
    ctx.strokeStyle='rgba(122,193,66,0.8)'; ctx.lineWidth=2.5;
    ctx.beginPath(); ctx.arc(0,0,30,0,Math.PI*2); ctx.stroke();
  }
  if(player.webSlowT>0){ ctx.font='14px sans-serif'; ctx.fillText('🕸️',24,10); }
  ctx.restore();
}

function drawFly(e){
  ctx.save();
  ctx.translate(e.x,e.y);
  const OUT='#1a0f08';
  const flap = Math.sin(e.wingPhase)*0.7;
  let bodyA,bodyB,eyeColor,angry,simple;
  if(e.type==='fly1'){ bodyA='#7d8896'; bodyB='#4a5260'; eyeColor='#1a0f08'; angry=false; simple=true; }
  else if(e.type==='fly2'){ bodyA='#f6c62e'; bodyB='#241a10'; eyeColor='#d4241c'; angry=true; simple=false; }
  else { bodyA='#e07a2a'; bodyB='#241a10'; eyeColor='#ff3b2f'; angry=true; simple=false; }

  ctx.fillStyle='rgba(225,240,255,0.65)';
  ctx.strokeStyle='rgba(255,255,255,0.8)'; ctx.lineWidth=1;
  ctx.save(); ctx.rotate(flap*0.3);
  ctx.beginPath(); ctx.ellipse(-13,-3,11.5,5.8,0.3,0,Math.PI*2); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.save(); ctx.rotate(-flap*0.3);
  ctx.beginPath(); ctx.ellipse(13,-3,11.5,5.8,-0.3,0,Math.PI*2); ctx.fill(); ctx.stroke();
  ctx.restore();

  ctx.fillStyle=bodyA;
  ctx.beginPath(); ctx.ellipse(0,3,11.5,10,0,0,Math.PI*2); ctx.fill();
  if(!simple){
    ctx.fillStyle=bodyB;
    ctx.fillRect(-11.5,-2.2,23,3.6);
    ctx.fillRect(-11.5,5,23,3.6);
  }
  ctx.lineWidth=2.2; ctx.strokeStyle=OUT; ctx.stroke();
  ctx.fillStyle='rgba(255,255,255,0.3)';
  ctx.beginPath(); ctx.ellipse(-4,-1,3,4.5,0.3,0,Math.PI*2); ctx.fill();

  ctx.fillStyle=simple?bodyA:bodyB;
  ctx.beginPath(); ctx.arc(0,-8,7.8,0,Math.PI*2); ctx.fill();
  ctx.lineWidth=2; ctx.strokeStyle=OUT; ctx.stroke();

  ctx.strokeStyle=OUT; ctx.lineWidth=2; ctx.lineCap='round';
  if(angry){
    ctx.beginPath(); ctx.moveTo(-8.5,-14); ctx.lineTo(-2,-11); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8.5,-14); ctx.lineTo(2,-11); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(-3.5,-15,3,3.6,5.8); ctx.stroke();
    ctx.beginPath(); ctx.arc(3.5,-15,3,3.6,5.8); ctx.stroke();
  }

  ctx.fillStyle=simple?'#fff':eyeColor;
  ctx.beginPath(); ctx.arc(-3.6,-9,3.5,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(3.6,-9,3.5,0,Math.PI*2); ctx.fill();
  ctx.lineWidth=1.4; ctx.strokeStyle=OUT; ctx.stroke();
  ctx.beginPath(); ctx.arc(-3.6,-9,3.5,0,Math.PI*2); ctx.stroke();
  ctx.beginPath(); ctx.arc(3.6,-9,3.5,0,Math.PI*2); ctx.stroke();
  if(simple){
    ctx.fillStyle=OUT;
    ctx.beginPath(); ctx.arc(-3.6,-9,1.7,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(3.6,-9,1.7,0,Math.PI*2); ctx.fill();
  }
  ctx.fillStyle='rgba(255,255,255,0.7)';
  ctx.beginPath(); ctx.arc(-4.6,-10,1,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(2.6,-10,1,0,Math.PI*2); ctx.fill();

  if(e.hp>1){
    ctx.strokeStyle='rgba(255,255,255,0.6)'; ctx.lineWidth=1;
    ctx.beginPath(); ctx.arc(0,3,11,-2.4,-0.6); ctx.stroke();
  }
  ctx.restore();
}

function drawBoss(e){
  if(e.type==='wasp') drawWaspBoss(e);
  else if(e.type==='spider') drawSpiderBoss(e);
  else drawBeetleBoss(e);
}

function drawWaspBoss(e){
  ctx.save();
  ctx.translate(e.x,e.y);
  const OUT='#150c06';
  const flap=Math.sin(e.legPhase*2)*0.5;
  ctx.fillStyle='rgba(225,240,255,0.6)'; ctx.strokeStyle='rgba(255,255,255,0.8)'; ctx.lineWidth=1.5;
  ctx.save(); ctx.rotate(flap*0.4);
  ctx.beginPath(); ctx.ellipse(-40,-10,30,14,0.3,0,Math.PI*2); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.save(); ctx.rotate(-flap*0.4);
  ctx.beginPath(); ctx.ellipse(40,-10,30,14,-0.3,0,Math.PI*2); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.fillStyle='#241a10';
  ctx.beginPath(); ctx.ellipse(0,20,34,26,0,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#f6c62e';
  for(let i=-1;i<=1;i++){ ctx.beginPath(); ctx.ellipse(0,20+i*14,30-Math.abs(i)*6,7,0,0,Math.PI*2); ctx.fill(); }
  ctx.lineWidth=4; ctx.strokeStyle=OUT; ctx.beginPath(); ctx.ellipse(0,20,34,26,0,0,Math.PI*2); ctx.stroke();
  ctx.fillStyle='#f6c62e';
  ctx.beginPath(); ctx.ellipse(0,-14,26,22,0,0,Math.PI*2); ctx.fill();
  ctx.lineWidth=3.5; ctx.strokeStyle=OUT; ctx.stroke();
  ctx.fillStyle='#d4241c';
  ctx.beginPath(); ctx.ellipse(-11,-18,7,9,0,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(11,-18,7,9,0,0,Math.PI*2); ctx.fill();
  ctx.lineWidth=2; ctx.strokeStyle=OUT; ctx.stroke();
  ctx.fillStyle='#f4c430';
  ctx.beginPath(); ctx.moveTo(-14,-34); ctx.lineTo(0,-48); ctx.lineTo(14,-34); ctx.closePath(); ctx.fill();
  ctx.lineWidth=2.5; ctx.strokeStyle=OUT; ctx.stroke();
  ctx.fillStyle='#3a2413';
  ctx.beginPath(); ctx.moveTo(-6,46); ctx.lineTo(0,60); ctx.lineTo(6,46); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawSpiderBoss(e){
  ctx.save();
  ctx.translate(e.x,e.y);
  const OUT='#150c06';
  const legSwing=Math.sin(e.legPhase)*10;
  ctx.strokeStyle=OUT; ctx.lineWidth=5; ctx.lineCap='round';
  for(let i=0;i<4;i++){
    const yOff=(i-1.5)*13;
    ctx.beginPath(); ctx.moveTo(-20,yOff*0.5); ctx.lineTo(-60,yOff+legSwing*(i%2?1:-1)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(20,yOff*0.5); ctx.lineTo(60,yOff-legSwing*(i%2?1:-1)); ctx.stroke();
  }
  ctx.fillStyle='#2b1b12';
  ctx.beginPath(); ctx.ellipse(0,16,36,30,0,0,Math.PI*2); ctx.fill();
  ctx.lineWidth=4; ctx.strokeStyle=OUT; ctx.stroke();
  ctx.fillStyle='#d4241c';
  ctx.beginPath(); ctx.moveTo(0,4); ctx.lineTo(8,18); ctx.lineTo(0,32); ctx.lineTo(-8,18); ctx.closePath(); ctx.fill();
  ctx.fillStyle='#4a2e17';
  ctx.beginPath(); ctx.ellipse(0,-20,22,18,0,0,Math.PI*2); ctx.fill();
  ctx.lineWidth=3.5; ctx.strokeStyle=OUT; ctx.stroke();
  ctx.fillStyle='#fff';
  for(let i=-1;i<=1;i++){
    ctx.beginPath(); ctx.arc(-10+i*8,-24,3,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(10-i*8,-24,3,0,Math.PI*2); ctx.fill();
  }
  ctx.fillStyle=OUT;
  for(let i=-1;i<=1;i++){
    ctx.beginPath(); ctx.arc(-10+i*8,-24,1.3,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(10-i*8,-24,1.3,0,Math.PI*2); ctx.fill();
  }
  ctx.restore();
}

function drawBeetleBoss(e){
  ctx.save();
  ctx.translate(e.x,e.y);
  const OUT='#150c06';
  const legSwing=Math.sin(e.legPhase)*8;
  ctx.strokeStyle=OUT; ctx.lineWidth=5; ctx.lineCap='round';
  for(let i=-1;i<=1;i++){
    ctx.beginPath(); ctx.moveTo(-38,i*15); ctx.lineTo(-62,i*15+legSwing*(i||1)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(38,i*15); ctx.lineTo(62,i*15-legSwing*(i||1)); ctx.stroke();
  }
  ctx.fillStyle='#3a271a';
  ctx.beginPath(); ctx.ellipse(0,2,54,37,0,0,Math.PI*2); ctx.fill();
  ctx.lineWidth=4.5; ctx.strokeStyle=OUT; ctx.stroke();
  ctx.fillStyle='#4d3624';
  ctx.beginPath(); ctx.ellipse(-4,-8,34,20,0,0,Math.PI*2); ctx.fill();
  ctx.strokeStyle=OUT; ctx.lineWidth=2.4;
  ctx.beginPath(); ctx.moveTo(0,-32); ctx.lineTo(0,32); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-40,4); ctx.lineTo(40,4); ctx.stroke();
  ctx.fillStyle='rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.ellipse(-16,-16,16,9,-0.3,0,Math.PI*2); ctx.fill();

  ctx.fillStyle='#e9d6ad';
  ctx.beginPath(); ctx.ellipse(-42,2,15,15,0,0,Math.PI*2); ctx.fill();
  ctx.lineWidth=3; ctx.strokeStyle=OUT; ctx.stroke();
  ctx.strokeStyle=OUT; ctx.lineWidth=5; ctx.lineCap='round';
  ctx.beginPath(); ctx.moveTo(-52,-6); ctx.lineTo(-64,-12); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-52,10); ctx.lineTo(-64,16); ctx.stroke();
  ctx.strokeStyle=OUT; ctx.lineWidth=3; ctx.lineCap='round';
  ctx.beginPath(); ctx.moveTo(-50,-6); ctx.lineTo(-38,-2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-50,10); ctx.lineTo(-38,7); ctx.stroke();
  ctx.fillStyle='#fff';
  ctx.beginPath(); ctx.arc(-44,-1,4.2,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(-44,8,4.2,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#d4241c';
  ctx.beginPath(); ctx.arc(-43,0,2.4,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(-43,9,2.4,0,Math.PI*2); ctx.fill();
  ctx.restore();
}

function drawWorms(){
  for(const w of worms){
    const pts = wormSegPositions(w);
    ctx.save();
    ctx.strokeStyle='#2b1b12'; ctx.lineWidth=w.segR*1.5+3; ctx.lineCap='round'; ctx.lineJoin='round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x,pts[0].y);
    for(let i=1;i<pts.length;i++) ctx.lineTo(pts[i].x,pts[i].y);
    ctx.stroke();
    ctx.strokeStyle='#5a3a1e'; ctx.lineWidth=w.segR*1.5;
    ctx.beginPath();
    ctx.moveTo(pts[0].x,pts[0].y);
    for(let i=1;i<pts.length;i++) ctx.lineTo(pts[i].x,pts[i].y);
    ctx.stroke();
    for(let i=0;i<pts.length;i++){
      const p=pts[i];
      const isHead = i===0;
      ctx.fillStyle = i%2===0 ? '#6b4423' : '#7a5230';
      ctx.beginPath(); ctx.arc(p.x,p.y, isHead? w.segR+2 : w.segR-2,0,Math.PI*2); ctx.fill();
      ctx.strokeStyle='#2b1b12'; ctx.lineWidth=1.6; ctx.stroke();
      ctx.strokeStyle='#3a2413'; ctx.lineWidth=1.6;
      ctx.beginPath(); ctx.moveTo(p.x-6,p.y+6); ctx.lineTo(p.x-10,p.y+11); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.x+6,p.y+6); ctx.lineTo(p.x+10,p.y+11); ctx.stroke();
      if(isHead){
        ctx.fillStyle='#fff';
        ctx.beginPath(); ctx.arc(p.x-4,p.y-3,3,0,Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(p.x+4,p.y-3,3,0,Math.PI*2); ctx.fill();
        ctx.fillStyle='#2b1b12';
        ctx.beginPath(); ctx.arc(p.x-4,p.y-3,1.4,0,Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(p.x+4,p.y-3,1.4,0,Math.PI*2); ctx.fill();
        ctx.strokeStyle='#2b1b12'; ctx.lineWidth=2; ctx.lineCap='round';
        ctx.beginPath(); ctx.moveTo(p.x-2,p.y-9); ctx.quadraticCurveTo(p.x-8,p.y-13,p.x-9,p.y-17); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(p.x+2,p.y-9); ctx.quadraticCurveTo(p.x+8,p.y-13,p.x+9,p.y-17); ctx.stroke();
      }
    }
    ctx.restore();
  }
}

function drawEnemies(){
  for(const e of enemies){
    if(e.kind==='fly') drawFly(e);
    else if(e.kind==='boss') drawBoss(e);
  }
}

function drawBullets(){
  ctx.font='20px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
  for(const b of bullets){
    ctx.save();
    ctx.translate(b.x,b.y);
    ctx.rotate(Math.sin(b.rot)*0.3);
    if(b.mega){
      ctx.shadowColor='#8b5a2b'; ctx.shadowBlur=28;
      ctx.font='56px sans-serif';
      ctx.fillText('💩', 0,0);
    } else if(b.pierce){
      ctx.shadowColor='#5da8ff'; ctx.shadowBlur=10;
      ctx.font = b.spicy ? '22px sans-serif' : '18px sans-serif';
      ctx.fillText('💩', 0,0);
    } else {
      ctx.font = b.spicy ? '22px sans-serif' : '18px sans-serif';
      ctx.fillText('💩', 0,0);
      if(b.spicy){ ctx.font='11px sans-serif'; ctx.fillText('🌶️', 10,-10); }
    }
    ctx.restore();
  }
  for(const b of enemyBullets){
    ctx.fillStyle = b.web ? '#c9b79c' : '#5a3a1e';
    ctx.beginPath(); ctx.arc(b.x,b.y,b.r,0,Math.PI*2); ctx.fill();
    ctx.strokeStyle='#2b1b12'; ctx.lineWidth=1.5; ctx.stroke();
    if(b.web){
      ctx.strokeStyle='#efe3c4'; ctx.lineWidth=1;
      ctx.beginPath(); ctx.moveTo(b.x-5,b.y); ctx.lineTo(b.x+5,b.y);
      ctx.moveTo(b.x,b.y-5); ctx.lineTo(b.x,b.y+5); ctx.stroke();
    }
  }
  ctx.textAlign='left'; ctx.textBaseline='alphabetic';
}

const POWERUP_ICONS = { triple:'3️⃣', spicy:'🌶️', shield:'🍃', laser:'⚡', slow:'🐌', magnet:'🧲', heart:'❤️' };

function drawPowerUps(){
  ctx.font='24px sans-serif'; ctx.textAlign='center';
  for(const p of powerUps){
    ctx.save();
    ctx.translate(p.x,p.y);
    ctx.fillStyle='rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(0,0,16,0,Math.PI*2); ctx.fill();
    ctx.strokeStyle='#2b1b12'; ctx.lineWidth=2; ctx.stroke();
    ctx.font='18px sans-serif';
    ctx.fillText(POWERUP_ICONS[p.type]||'❓', 0, 7);
    ctx.restore();
  }
  ctx.textAlign='left';
}

function drawParticles(){
  for(const p of particles){
    ctx.globalAlpha = Math.max(0,p.life/p.maxLife);
    ctx.fillStyle=p.color;
    ctx.beginPath(); ctx.arc(p.x,p.y,p.size,0,Math.PI*2); ctx.fill();
  }
  ctx.globalAlpha=1;
}

function drawPopups(){
  ctx.textAlign='center';
  for(const p of popups){
    ctx.globalAlpha=Math.max(0,p.life/0.8);
    ctx.font='bold 14px Trebuchet MS';
    ctx.strokeStyle='#2b1b12'; ctx.lineWidth=3;
    ctx.strokeText(p.text,p.x,p.y);
    ctx.fillStyle=p.color;
    ctx.fillText(p.text,p.x,p.y);
  }
  ctx.globalAlpha=1; ctx.textAlign='left';
}

/* ============================ FLOW ============================ */
function showMenu(){
  state='menu';
  ovContent.innerHTML = `
    <div class="bigpoop">💩</div>
    <h1>CAGALA</h1>
    <div class="sub">UNA PARODIA DE GALAGA</div>
    <p class="desc">Eres una hormiguita en el picnic. Dispara caca con la boca y defiende el mantel de las moscas invasoras, la oruga gigante y sus tres jefes: el Escarabajo Gigante, la Avispa Reina y la Araña. Junta puntos para ganar vidas extra y encadena bajas para subir tu combo.</p>
    <button class="playbtn" id="startBtn">JUGAR</button>
    <div id="controlsHint">${isTouch? 'Usa los botones para moverte y disparar' : 'Flechas / A-D para moverte · ESPACIO para disparar · E para poder especial'}</div>
  `;
  overlay.classList.remove('hidden');
  document.getElementById('startBtn').addEventListener('click', ()=>{ requestGameFullscreen(); resetGame(); state='playing'; overlay.classList.add('hidden'); startMusic(); showPauseBtn(); showFsBtn(); });
}

function endGame(){
  bgMusic.pause();
  pauseBtnEl.classList.add('hidden');
  setTimeout(()=>{
    state='gameover';
    ovContent.innerHTML = `
      <div class="bigpoop">💀💩</div>
      <h1 style="font-size:38px;">FIN DEL JUEGO</h1>
      <div id="scoreLine">PUNTAJE: ${String(score).padStart(6,'0')} &nbsp;·&nbsp; MUNDO ${world}-${isBossWave?'B':wave}</div>
      <button class="playbtn" id="retryBtn">JUGAR DE NUEVO</button>
    `;
    overlay.classList.remove('hidden');
    document.getElementById('retryBtn').addEventListener('click', ()=>{ requestGameFullscreen(); resetGame(); state='playing'; overlay.classList.add('hidden'); startMusic(); showPauseBtn(); showFsBtn(); });
  }, 900);
}

function handleStartInput(){
  const btn = document.getElementById('startBtn') || document.getElementById('retryBtn');
  if(btn) btn.click();
}

showMenu();
requestAnimationFrame(loop);

})();
