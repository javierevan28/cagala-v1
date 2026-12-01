(function() {
        "use strict";

        /* ============================ SETTINGS & PERSISTENCE ============================ */
        const SETTINGS_KEY = 'cagala_settings';
        const STATS_KEY = 'cagala_stats';

        const defaultSettings = {
            musicVolume: 0.7,
            sfxVolume: 0.8,
            muted: false,
            difficulty: 'normal', // easy, normal, hard
            vibration: true,
            autoFire: false
        };

        const defaultStats = {
            gamesPlayed: 0,
            enemiesKilled: 0,
            bossesDefeated: 0,
            highScore: 0,
            maxWorld: 1
        };

        function loadSettings() {
            try {
                const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
                return {...defaultSettings, ...saved };
            } catch (e) { return {...defaultSettings }; }
        }

        function saveSettings(s) {
            try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch (e) {}
        }

        function loadStats() {
            try {
                const saved = JSON.parse(localStorage.getItem(STATS_KEY) || '{}');
                return {...defaultStats, ...saved };
            } catch (e) { return {...defaultStats }; }
        }

        function saveStats(s) {
            try { localStorage.setItem(STATS_KEY, JSON.stringify(s)); } catch (e) {}
        }

        const settings = loadSettings();
        const stats = loadStats();

        /* ============================ HAPTIC FEEDBACK ============================ */
        function vibrate(pattern) {
            if (!settings.vibration) return;
            try {
                if (navigator.vibrate) navigator.vibrate(pattern);
            } catch (e) {}
        }
        const HAPTIC = {
            light: () => vibrate(10),
            medium: () => vibrate(25),
            heavy: () => vibrate(50),
            double: () => vibrate([20, 30, 20]),
            error: () => vibrate([50, 50, 50]),
            success: () => vibrate([30, 20, 30, 20, 30])
        };

        /* ============================ SCREEN ORIENTATION LOCK ============================ */
        function tryLockLandscape() {
            if (!screen.orientation || !screen.orientation.lock) return;
            if (isTouch) {
                screen.orientation.lock('landscape').catch(() => {});
            }
        }

        function unlockOrientation() {
            if (!screen.orientation || !screen.orientation.unlock) return;
            screen.orientation.unlock();
        }

        /* ============================ SETUP ============================ */
        const cv = document.getElementById('game');
        const ctx = cv.getContext('2d');
        const W = cv.width,
            H = cv.height;
        const overlay = document.getElementById('overlay');
        const ovContent = document.getElementById('ovContent');
        const rotateMsg = document.getElementById('rotateMsg');
        const wrapEl = document.getElementById('wrap');
        const bgMusic = document.getElementById('bgMusic');
        bgMusic.volume = settings.muted ? 0 : settings.musicVolume;

        const sfxCache = {};

        function playSfx(src, volume) {
            if (settings.muted) return;
            try {
                let base = sfxCache[src];
                if (!base) {
                    base = new Audio(src);
                    base.preload = 'auto';
                    sfxCache[src] = base;
                }
                const node = base.cloneNode(true);
                node.volume = (volume == null ? 1 : volume) * settings.sfxVolume;
                node.play().catch(() => {});
            } catch (e) {}
        }

        function playShootSfx() { playSfx('disparo.mp3', 0.5); }

        function playExplosionSfx() { playSfx('explosion.mp3', 0.7); }
        bgMusic.addEventListener('error', () => {
            const err = bgMusic.error;
            console.warn('CAGALA: no se pudo cargar Cagala.mp3', err ? 'code=' + err.code : '');
        });
        let musicWanted = false;

        // ===== MÚSICA DE JEFE =====
        // Segunda pista: suena en lugar de Cagala.mp3 mientras hay un jefe en pantalla
        // (sardinas, escarabajo, avispa reina, araña, iguana...). Se crea por código,
        // así no hace falta tocar el index.html.
        const bossMusic = new Audio('jefe.mp3');
        bossMusic.loop = true; // se repite mientras dure la pelea
        bossMusic.preload = 'auto';
        bossMusic.volume = settings.muted ? 0 : settings.musicVolume;
        bossMusic.addEventListener('error', () => {
            const err = bossMusic.error;
            console.warn('CAGALA: no se pudo cargar jefe.mp3', err ? 'code=' + err.code : '');
        });

        // Pista que debe sonar ahora: 'normal' (Cagala.mp3) o 'boss' (jefe.mp3)
        let currentTrack = 'normal';

        // Devuelve el elemento <audio> de la pista activa
        function activeMusic() { return currentTrack === 'boss' ? bossMusic : bgMusic; }

        // Aplica el volumen actual a las dos pistas (respeta silenciar y el slider)
        function applyMusicVolume() {
            const v = settings.muted ? 0 : settings.musicVolume;
            bgMusic.volume = v;
            bossMusic.volume = v;
        }

        // Pausa las dos pistas (pausa, menú, game over)
        function pauseAllMusic() {
            bgMusic.pause();
            bossMusic.pause();
        }

        // Cambia de pista. La normal se pausa (conserva su posición para continuar
        // después del jefe) y la del jefe siempre arranca desde el inicio.
        function setTrack(track) {
            if (track === currentTrack) return;
            currentTrack = track;
            // Solo suena si ya empezó la música y la partida está en curso
            if (!musicWanted || state !== 'playing') return;
            try {
                if (track === 'boss') {
                    bgMusic.pause();
                    bossMusic.currentTime = 0;
                    bossMusic.volume = settings.muted ? 0 : settings.musicVolume;
                    bossMusic.play().catch(() => {});
                } else {
                    bossMusic.pause();
                    bossMusic.currentTime = 0;
                    bgMusic.currentTime = 0; // Cagala.mp3 vuelve a empezar desde el principio
                    bgMusic.volume = settings.muted ? 0 : settings.musicVolume;
                    bgMusic.play().catch(() => {});
                }
            } catch (e) {}
        }

        // Guardián: se ejecuta en cada frame y corrige descuadres.
        // - Si el juego NO está en 'playing' (pausa, menú, game over), nada suena.
        // - Si la pista activa es una, la otra siempre queda pausada.
        function syncMusic() {
            if (!musicWanted) return;
            const act = activeMusic();
            const other = (act === bgMusic) ? bossMusic : bgMusic;
            if (!other.paused) other.pause(); // nunca dos canciones a la vez
            if (state !== 'playing' && !act.paused) act.pause(); // en pausa no suena nada
        }

        function startMusic() {
            musicWanted = true;
            try {
                // Se detienen las dos y arranca solo la pista que corresponda
                pauseAllMusic();
                const m = activeMusic();
                m.currentTime = 0;
                applyMusicVolume();
                const p = m.play();
                if (p && p.catch) p.catch(() => { /* autoplay blocked, will retry on next interaction */ });
            } catch (e) {}
        }
        // fallback: if playback was blocked, resume on the next tap/key anywhere
        function retryMusicIfNeeded() {
            const m = activeMusic();
            if (musicWanted && state === 'playing' && m.paused) {
                m.play().catch(() => {});
            }
        }
        window.addEventListener('keydown', retryMusicIfNeeded);
        window.addEventListener('mousedown', retryMusicIfNeeded);
        window.addEventListener('touchstart', retryMusicIfNeeded, { passive: true });

        // High score persistence
        const HIGH_SCORE_KEY = 'cagala_highscore';

        function getHighScore() {
            try { return parseInt(localStorage.getItem(HIGH_SCORE_KEY), 10) || 0; } catch (e) { return 0; }
        }

        function setHighScore(val) {
            try { localStorage.setItem(HIGH_SCORE_KEY, String(val)); } catch (e) {}
        }

        // Settings menu elements
        const settingsBtnEl = document.getElementById('settingsBtn');
        const settingsOverlay = document.getElementById('settingsOverlay');
        const settingsCloseBtn = document.getElementById('settingsCloseBtn');

        function openSettings() {
            settingsOverlay.classList.remove('hidden');
            populateSettingsUI();
            settingsCloseBtn.focus();
            announceToScreenReader('Menú de ajustes abierto');
        }

        function closeSettings() {
            settingsOverlay.classList.add('hidden');
            announceToScreenReader('Menú de ajustes cerrado');
        }
        settingsBtnEl.addEventListener('click', openSettings);
        settingsBtnEl.addEventListener('touchstart', (e) => {
            e.preventDefault();
            openSettings();
        }, { passive: false });
        settingsBtnEl.addEventListener('keydown', (e) => {
            if (e.code === 'Enter' || e.code === 'Space') {
                e.preventDefault();
                openSettings();
            }
        });
        settingsCloseBtn.addEventListener('click', closeSettings);
        settingsOverlay.addEventListener('click', (e) => { if (e.target === settingsOverlay) closeSettings(); });

        function populateSettingsUI() {
            // Volúmenes
            document.getElementById('musicVolume').value = Math.round(settings.musicVolume * 100);
            document.getElementById('musicVolumeVal').textContent = Math.round(settings.musicVolume * 100) + '%';
            document.getElementById('sfxVolume').value = Math.round(settings.sfxVolume * 100);
            document.getElementById('sfxVolumeVal').textContent = Math.round(settings.sfxVolume * 100) + '%';
            // Mute
            document.getElementById('muteToggle').classList.toggle('on', settings.muted);
            document.getElementById('muteToggle').setAttribute('aria-checked', settings.muted);
            // Difficulty
            document.getElementById('difficultySelect').value = settings.difficulty;
            // Vibration
            document.getElementById('vibrationToggle').classList.toggle('on', settings.vibration);
            document.getElementById('vibrationToggle').setAttribute('aria-checked', settings.vibration);
            // Auto-fire
            document.getElementById('autoFireToggle').classList.toggle('on', settings.autoFire);
            document.getElementById('autoFireToggle').setAttribute('aria-checked', settings.autoFire);
            // Stats
            document.getElementById('statGames').textContent = stats.gamesPlayed;
            document.getElementById('statKills').textContent = stats.enemiesKilled;
            document.getElementById('statBosses').textContent = stats.bossesDefeated;
            document.getElementById('statHighScore').textContent = String(stats.highScore).padStart(6, '0');
            document.getElementById('statMaxWorld').textContent = stats.maxWorld;
        }

        // Settings event listeners
        document.getElementById('musicVolume').addEventListener('input', (e) => {
            settings.musicVolume = e.target.value / 100;
            document.getElementById('musicVolumeVal').textContent = e.target.value + '%';
            applyMusicVolume();
            saveSettings(settings);
        });
        document.getElementById('sfxVolume').addEventListener('input', (e) => {
            settings.sfxVolume = e.target.value / 100;
            document.getElementById('sfxVolumeVal').textContent = e.target.value + '%';
            saveSettings(settings);
        });
        document.getElementById('muteToggle').addEventListener('click', () => {
            settings.muted = !settings.muted;
            document.getElementById('muteToggle').classList.toggle('on', settings.muted);
            document.getElementById('muteToggle').setAttribute('aria-checked', settings.muted);
            applyMusicVolume();
            saveSettings(settings);
            HAPTIC.light();
        });
        document.getElementById('muteToggle').addEventListener('keydown', (e) => {
            if (e.code === 'Enter' || e.code === 'Space') {
                e.preventDefault();
                e.target.click();
            }
        });
        document.getElementById('difficultySelect').addEventListener('change', (e) => {
            settings.difficulty = e.target.value;
            saveSettings(settings);
            HAPTIC.light();
        });
        document.getElementById('vibrationToggle').addEventListener('click', () => {
            settings.vibration = !settings.vibration;
            document.getElementById('vibrationToggle').classList.toggle('on', settings.vibration);
            document.getElementById('vibrationToggle').setAttribute('aria-checked', settings.vibration);
            saveSettings(settings);
            if (settings.vibration) HAPTIC.medium();
        });
        document.getElementById('vibrationToggle').addEventListener('keydown', (e) => {
            if (e.code === 'Enter' || e.code === 'Space') {
                e.preventDefault();
                e.target.click();
            }
        });
        document.getElementById('autoFireToggle').addEventListener('click', () => {
            settings.autoFire = !settings.autoFire;
            document.getElementById('autoFireToggle').classList.toggle('on', settings.autoFire);
            document.getElementById('autoFireToggle').setAttribute('aria-checked', settings.autoFire);
            saveSettings(settings);
            HAPTIC.light();
        });
        document.getElementById('autoFireToggle').addEventListener('keydown', (e) => {
            if (e.code === 'Enter' || e.code === 'Space') {
                e.preventDefault();
                e.target.click();
            }
        });

        const pauseBtnEl = document.getElementById('pauseBtn');

        function showPauseBtn() { if (isTouch) pauseBtnEl.classList.remove('hidden'); }

        function togglePause() {
            if (state === 'playing') {
                state = 'paused';
                pauseAllMusic(); // pausa la música normal o la del jefe
                pauseBtnEl.textContent = '▶';
                announceToScreenReader('Juego pausado');
                ovContent.innerHTML = `
      <div class="bigpoop">⏸</div>
      <h1 class="ov-title-sm">PAUSADO</h1>
      <div class="pause-score">Puntaje: ${String(score).padStart(6,'0')}</div>
      <button class="playbtn" id="resumeBtn" autofocus>REANUDAR</button>
      <button class="playbtn menu-btn" id="menuBtn">MENÚ PRINCIPAL</button>
    `;
                overlay.classList.remove('hidden');
                const resumeBtn = document.getElementById('resumeBtn');
                const menuBtn = document.getElementById('menuBtn');
                resumeBtn.addEventListener('click', togglePause);
                menuBtn.addEventListener('click', () => {
                    overlay.classList.add('hidden');
                    showMenu();
                });
                resumeBtn.focus();
            } else if (state === 'paused') {
                state = 'playing';
                if (musicWanted) activeMusic().play().catch(() => {}); // reanuda la pista activa
                pauseBtnEl.textContent = '⏸';
                announceToScreenReader('Juego reanudado');
                overlay.classList.add('hidden');
            }
        }
        pauseBtnEl.addEventListener('click', togglePause);
        pauseBtnEl.addEventListener('touchstart', ev => {
            ev.preventDefault();
            togglePause();
        }, { passive: false });

        const fsBtnEl = document.getElementById('fsBtn');

        function showFsBtn() { if (isTouch) fsBtnEl.classList.remove('hidden'); }

        function hideFsBtn() { if (isTouch) fsBtnEl.classList.add('hidden'); }
        fsBtnEl.addEventListener('click', () => requestGameFullscreen());
        fsBtnEl.addEventListener('touchstart', ev => {
            ev.preventDefault();
            requestGameFullscreen();
        }, { passive: false });

        const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
        if (isTouch) wrapEl.classList.add('touch-controls');

        const SIDE_PANEL_W = 88; // debe coincidir con el ancho de .sidePanel en styles.css
        function resize() {
            const stage = document.getElementById('stage');
            // en táctil reservamos el ancho de los paneles laterales para que el
            // canvas NUNCA quede tapado por los controles, aunque sobre espacio café
            const reserved = isTouch ? (SIDE_PANEL_W + 14) * 2 : 0;
            const maxW = window.innerWidth - 20 - reserved;
            const maxH = window.innerHeight - 20;
            const scale = Math.min(maxW / W, maxH / H, 1.6);
            stage.style.width = (W * scale) + 'px';
            stage.style.height = (H * scale) + 'px';
            cv.style.width = (W * scale) + 'px';
            cv.style.height = (H * scale) + 'px';
        }
        window.addEventListener('resize', resize);
        resize();

        function requestGameFullscreen() {
            const el = document.documentElement;
            const req = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen;
            if (!req) return;
            try {
                const p = req.call(el);
                if (p && p.catch) p.catch(() => { /* el navegador lo bloqueó, seguimos sin fullscreen */ });
            } catch (e) { /* algunos navegadores viejos lanzan en vez de rechazar la promesa */ }
        }

        // Función para anunciar cambios de estado a lectores de pantalla
        function announceToScreenReader(message) {
            const announcer = document.getElementById('sr-announcer');
            if (announcer) {
                announcer.textContent = '';
                announcer.textContent = message;
            }
        }

        function checkOrientation() {
            if (!isTouch) return;
            const portrait = window.innerHeight > window.innerWidth;
            rotateMsg.classList.toggle('force-show', portrait);
            wrapEl.classList.toggle('force-hide', portrait);
            if (!portrait) {
                resize();
                tryLockLandscape();
            } else {
                unlockOrientation();
            }
        }
        window.addEventListener('resize', checkOrientation);
        window.addEventListener('orientationchange', checkOrientation);
        checkOrientation();

        /* ============================ INPUT ============================ */
        const keys = {};
        let fireHeld = false,
            moveLeft = false,
            moveRight = false;

        window.addEventListener('keydown', e => {
            keys[e.code] = true;
            if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
            if (e.code === 'Space') fireHeld = true;
            if (e.code === 'KeyE' || e.code === 'ShiftLeft') tryUltimate();
            if (e.code === 'Escape') {
                if (!settingsOverlay.classList.contains('hidden')) {
                    closeSettings();
                } else {
                    togglePause();
                }
            }
            if (e.code === 'KeyP') { togglePause(); }
            if (e.code === 'Enter') { if (state !== 'playing') handleStartInput(); }
        });
        window.addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'Space') fireHeld = false; });

        function bindHold(el, onDown, onUp) {
            if (!el) return;
            const onMouseUp = () => {
                onUp();
                el.classList.remove('touch-active');
            };
            const onTouchEnd = (ev) => {
                ev.preventDefault();
                onUp();
                el.classList.remove('touch-active');
            };
            const onTouchStart = (ev) => {
                ev.preventDefault();
                onDown();
                el.classList.add('touch-active');
            };
            const onMouseDown = (ev) => {
                ev.preventDefault();
                onDown();
                el.classList.add('touch-active');
            };

            el.addEventListener('touchstart', onTouchStart, { passive: false });
            el.addEventListener('touchend', onTouchEnd, { passive: false });
            el.addEventListener('touchcancel', onTouchEnd, { passive: false });
            el.addEventListener('mousedown', onMouseDown);
            el.addEventListener('mouseleave', onMouseUp);
            window.addEventListener('mouseup', onMouseUp);

            // Return cleanup function
            return () => {
                el.removeEventListener('touchstart', onTouchStart);
                el.removeEventListener('touchend', onTouchEnd);
                el.removeEventListener('touchcancel', onTouchEnd);
                el.removeEventListener('mousedown', onMouseDown);
                el.removeEventListener('mouseleave', onMouseUp);
                window.removeEventListener('mouseup', onMouseUp);
            };
        }

        // Store cleanup functions for potential future use
        const cleanupFns = [];
        cleanupFns.push(bindHold(document.getElementById('btnLeft'), () => moveLeft = true, () => moveLeft = false));
        cleanupFns.push(bindHold(document.getElementById('btnRight'), () => moveRight = true, () => moveRight = false));
        cleanupFns.push(bindHold(document.getElementById('shootBtn'), () => fireHeld = true, () => fireHeld = false));
        const ultEl = document.getElementById('ultBtn');
        if (ultEl) {
            ultEl.addEventListener('touchstart', ev => {
                ev.preventDefault();
                tryUltimate();
            });
            ultEl.addEventListener('mousedown', () => tryUltimate());
            // Soporte de teclado para botones táctiles
            ultEl.addEventListener('keydown', (e) => {
                if (e.code === 'Enter' || e.code === 'Space') {
                    e.preventDefault();
                    tryUltimate();
                }
            });
        }

        // Soporte de teclado para botones de movimiento y disparo
        ['btnLeft', 'btnRight', 'shootBtn'].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.addEventListener('keydown', (e) => {
                    if (e.code === 'Enter' || e.code === 'Space') {
                        e.preventDefault();
                        el.click();
                    }
                });
            }
        });
        overlay.addEventListener('touchstart', ev => {
            if (state === 'menu' || state === 'gameover') {
                ev.preventDefault();
                requestGameFullscreen();
                handleStartInput();
            }
            // en 'paused' NO interceptamos: dejamos que el toque llegue de forma normal
            // al botón REANUDAR, que tiene su propio listener de click.
        }, { passive: false });
        overlay.addEventListener('mousedown', () => {
            if (state === 'menu' || state === 'gameover') {
                requestGameFullscreen();
                handleStartInput();
            }
        });

        // Prevenir pull-to-refresh y zoom en móvil
        document.addEventListener('touchmove', (e) => {
            if (isTouch && e.touches.length > 1) e.preventDefault();
        }, { passive: false });
        document.addEventListener('touchstart', (e) => {
            if (isTouch && e.touches.length > 1) e.preventDefault();
        }, { passive: false });
        // Prevenir menú contextual en controles táctiles
        ['btnLeft', 'btnRight', 'shootBtn', 'ultBtn'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('contextmenu', e => e.preventDefault());
        });

        /* ============================ STATE ============================ */
        let state = 'menu';
        let score = 0,
            lives = 3,
            world = 1,
            wave = 1,
            isBossWave = false;
        const WAVES_PER_WORLD = 3;
        const MAX_LIVES = 3;

        // jefes disponibles, rotan cada mundo
        const BOSS_TYPES = ['sardine', 'beetle', 'wasp', 'spider', 'iguana'];
        const BOSS_NAMES = {
            beetle: 'EL ESCARABAJO GIGANTE',
            wasp: 'LA AVISPA REINA',
            spider: 'LA ARAÑA',
            iguana: 'LA IGUANA MONUMENTAL',
            sardine: 'EL BANCO DE SARDINAS'
        };

        // combo / racha de puntaje
        let comboCount = 0,
            comboTimer = 0;
        const COMBO_WINDOW = 1.8;

        // vida extra por puntaje
        let nextLifeScore = 20000;
        const LIFE_SCORE_STEP = 20000;

        // bonus de oleada perfecta (sin recibir daño)
        let waveHitTaken = false;

        // modificador aleatorio de la oleada actual
        let currentModifier = 'normal';
        const MODIFIERS = ['normal', 'veloz', 'doble', 'blindado'];

        // campo de enlentecimiento sobre TODOS los enemigos (power-up "lento")
        let enemySlowT = 0;

        let player = null,
            bullets = [],
            enemies = [],
            enemyBullets = [],
            powerUps = [],
            particles = [],
            popups = [],
            worms = [];
        let poopMeter = 0;
        const POOP_MAX = 100;
        let waveTransitionTimer = 0;
        let shakeTime = 0,
            shakeMag = 0;
        let hitFlash = 0;
        let wormTimer = 3;

        /* ============================ OBJECT POOLS ============================ */
        // Pools para evitar asignaciones frecuentes de memoria
        const bulletPool = [];
        const enemyBulletPool = [];
        const particlePool = [];
        const popupPool = [];
        const MAX_POOL_SIZE = 500;

        function getBullet() {
            return bulletPool.pop() || { hitSet: null };
        }

        function releaseBullet(b) {
            b.x = b.y = b.vx = b.vy = b.dmg = b.spic = b.pierce = b.r = b.rot = 0;
            b.hit = b.mega = b.trailT = false;
            b.hitSet = null;
            if (bulletPool.length < MAX_POOL_SIZE) bulletPool.push(b);
        }

        function getEnemyBullet() {
            return enemyBulletPool.pop() || {};
        }

        function releaseEnemyBullet(b) {
            b.x = b.y = b.vx = b.vy = b.r = b.web = 0;
            b.hit = false;
            if (enemyBulletPool.length < MAX_POOL_SIZE) enemyBulletPool.push(b);
        }

        function getParticle() {
            return particlePool.pop() || {};
        }

        function releaseParticle(p) {
            p.x = p.y = p.vx = p.vy = p.life = p.maxLife = p.color = p.size = 0;
            if (particlePool.length < MAX_POOL_SIZE) particlePool.push(p);
        }

        function getPopup() {
            return popupPool.pop() || {};
        }

        function releasePopup(p) {
            p.x = p.y = p.text = p.color = p.life = p.vy = 0;
            if (popupPool.length < MAX_POOL_SIZE) popupPool.push(p);
        }

        function difficultyFactor() {
            // sube gradualmente con el mundo, tope en x1.7
            const base = Math.min(1.7, 1 + (world - 1) * 0.09);
            const diffMult = settings.difficulty === 'easy' ? 0.7 : (settings.difficulty === 'hard' ? 1.4 : 1.0);
            return base * diffMult;
        }

        function comboMultiplier(n) {
            if (n >= 10) return 4;
            if (n >= 6) return 3;
            if (n >= 3) return 2;
            return 1;
        }

        function awardKillScore(basePts, x, y) {
            comboCount++;
            comboTimer = COMBO_WINDOW;
            const mult = comboMultiplier(comboCount);
            const pts = Math.round(basePts * mult);
            score += pts;
            spawnPopup(x, y - 10, '+' + pts + (mult > 1 ? ' x' + mult : ''), mult > 1 ? '#5da8ff' : '#fff8e0');
            checkExtraLife();
        }

        function checkExtraLife() {
            while (score >= nextLifeScore) {
                if (lives < MAX_LIVES) {
                    lives++;
                    spawnPopup(player ? player.x : W / 2, player ? player.y - 60 : 80, '¡1UP!', '#f4c430');
                    screenShake(6, 0.3);
                }
                nextLifeScore += LIFE_SCORE_STEP;
            }
        }

        function pickPowerUpType() {
            // el peso del corazón se calcula para que, EL DÍA QUE CAE UN POWER-UP,
            // la probabilidad de que sea corazón sea ~10% con 2 vidas y ~65% con 1 vida
            const table = [
                { type: 'triple', w: 22 },
                { type: 'spicy', w: 22 },
                { type: 'shield', w: 12 },
                { type: 'laser', w: 10 },
                { type: 'slow', w: 10 },
                { type: 'magnet', w: 8 },
                { type: 'freeze', w: 8 }, // Nuevo: congela enemigos
                { type: 'nuke', w: 5 }, // Nuevo: elimina todos en pantalla
                { type: 'heart', w: lives <= 1 ? 186 : (lives === 2 ? 11 : 0) },
            ];
            const total = table.reduce((s, t) => s + t.w, 0);
            let r = Math.random() * total;
            for (const t of table) {
                if (r < t.w) return t.type;
                r -= t.w;
            }
            return 'triple';
        }

        function rand(a, b) { return a + Math.random() * (b - a); }

        function dist2(x1, y1, x2, y2) {
            const dx = x1 - x2,
                dy = y1 - y2;
            return dx * dx + dy * dy;
        }

        function resetGame() {
            score = 0;
            lives = 3;
            world = 1;
            wave = 1;
            poopMeter = 0;
            nextLifeScore = LIFE_SCORE_STEP;
            comboCount = 0;
            comboTimer = 0;
            enemySlowT = 0;
            player = {
                x: W / 2,
                y: H - 70,
                w: 34,
                h: 30,
                speed: 280,
                cooldown: 0,
                fireRate: 0.28,
                triple: 0,
                spicy: 0,
                invuln: 0,
                dead: false,
                legPhase: 0,
                shield: 0,
                laserT: 0,
                magnetT: 0,
                webSlowT: 0,
                freezeT: 0
            };
            bullets = [];
            enemies = [];
            enemyBullets = [];
            powerUps = [];
            particles = [];
            popups = [];
            worms = [];

            // Stats tracking
            stats.gamesPlayed++;
            saveStats(stats);

            buildWave();
            showPauseBtn();
            showFsBtn();
        }

        function buildWave() {
            enemies = [];
            enemyBullets = [];
            bullets = [];
            powerUps = [];
            worms = [];
            waveTransitionTimer = 0;
            wormTimer = rand(3, 5);
            waveHitTaken = false;
            isBossWave = (wave > WAVES_PER_WORLD);
            if (isBossWave) {
                currentModifier = 'normal';
                enemySlowT = 0; // el poder de "enemigos lentos" no pasa a la pelea de jefe
                spawnBoss();
                setTrack('boss'); // entra el jefe -> suena jefe.mp3
                const bossName = BOSS_NAMES[BOSS_TYPES[(world - 1) % BOSS_TYPES.length]];
                announceToScreenReader(`¡Jefe! ${bossName}. Mundo ${world}.`);
                spawnPopup(W / 2, H / 2 - 60, `¡${bossName}!`, '#f4c430');
            } else {
                setTrack('normal'); // oleada normal -> vuelve Cagala.mp3
                currentModifier = pickModifier();
                spawnFormation();
                if (currentModifier !== 'normal') announceModifier(currentModifier);
                announceToScreenReader(`Mundo ${world}, oleada ${wave}.`);
            }
        }

        function pickModifier() {
            if (world <= 1) return 'normal'; // el mundo 1 siempre es normal, para no golpear tan pronto
            const specialChance = Math.min(0.6, 0.12 + world * 0.05);
            if (Math.random() >= specialChance) return 'normal';
            const specials = MODIFIERS.filter(m => m !== 'normal');
            return specials[Math.floor(Math.random() * specials.length)];
        }

        function announceModifier(mod) {
            const labels = { veloz: '¡OLEADA VELOZ!', doble: '¡DISPARO DOBLE!', blindado: '¡OLEADA BLINDADA!' };
            const colors = { veloz: '#5da8ff', doble: '#e0483e', blindado: '#c9b79c' };
            spawnPopup(W / 2, 100, labels[mod] || '', colors[mod] || '#fff8e0');
        }

        function spawnFormation() {
            const rows = Math.min(2 + Math.floor((world - 1) / 1), 3);
            const cols = Math.min(7 + world, 12);
            const spacingX = Math.min(64, (W - 160) / cols);
            const startX = W / 2 - (cols - 1) * spacingX / 2;
            const startY = 50;
            const spacingY = 40;
            const types = ['fly1', 'fly2', 'fly3'];
            const armored = currentModifier === 'blindado';
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    const fx = startX + c * spacingX;
                    const fy = startY + r * spacingY;
                    const type = types[Math.min(r, types.length - 1)];
                    let hp = type === 'fly3' ? 2 : 1;
                    if (armored) hp += 1;
                    const entryDelay = (r * cols + c) * 0.06;
                    enemies.push({
                        kind: 'fly',
                        type,
                        hp,
                        maxHp: hp,
                        formationX: fx,
                        formationY: fy,
                        x: (c % 2 === 0 ? -40 : W + 40),
                        y: -60 - r * 20,
                        entryT: 0,
                        entryDelay,
                        entered: false,
                        diving: false,
                        diveT: 0,
                        wingPhase: Math.random() * 10,
                        r: 14,
                        shootCd: (1 + Math.random() * 2) / difficultyFactor()
                    });
                }
            }
        }

        function spawnBoss() {
            const type = BOSS_TYPES[(world - 1) % BOSS_TYPES.length];
            const baseHp = Math.round((40 + (world - 1) * 20) * (1 + (world - 1) * 0.03));
            const e = {
                kind: 'boss',
                type,
                x: W / 2,
                y: -120,
                targetY: 120,
                w: 120,
                h: 90,
                hp: baseHp,
                maxHp: baseHp,
                dir: 1,
                speed: 70,
                shootCd: 1.4,
                phase: 1,
                entering: true,
                legPhase: 0,
                introT: 0,
                introDur: 2.5 // Para animación de entrada épica
            };
            if (type === 'wasp') {
                e.targetY = 110;
                e.speed = 110;
                e.zigT = 0;
                e.summonCd = rand(4, 5.5);
            }
            if (type === 'spider') {
                e.targetY = 130;
                e.speed = 50;
                e.webCd = rand(2.5, 3.5);
                e.swayT = 0;
            }
            if (type === 'iguana') {
                e.targetY = 140;
                e.speed = 45;
                e.tailSwingT = 0;
                e.tongueCd = rand(3, 4.5);
                e.chargeCd = rand(6, 8);
                e.isCharging = false;
                e.chargeDir = 0;
                e.frozenT = 0;
            }
            if (type === 'sardine') {
                e.targetY = 100;
                e.speed = 0;
                e.schoolOffset = 0;
                e.schoolPhase = 0;
                e.dashCd = rand(4, 6);
                e.bubbleCd = rand(2.5, 3.5);
                e.shootCd = rand(1.5, 2.5);
                e.sardines = [];
                initSardineSchool(e);
            }
            enemies.push(e);
        }

        function summonBees(e) {
            for (let i = 0; i < 2; i++) {
                const side = i === 0 ? -1 : 1;
                enemies.push({
                    kind: 'fly',
                    type: 'fly2',
                    hp: 1,
                    maxHp: 1,
                    formationX: e.x + side * 70,
                    formationY: e.y + 90,
                    x: e.x + side * 70,
                    y: e.y + 50,
                    entryT: 0,
                    entryDelay: 0,
                    entered: true,
                    diving: false,
                    diveT: 0,
                    wingPhase: Math.random() * 10,
                    r: 14,
                    shootCd: (1 + Math.random() * 2) / difficultyFactor()
                });
            }
        }

        function spawnWorm(side) {
            const fromLeft = side === 'left';
            const p0 = { x: fromLeft ? -50 : W + 50, y: rand(H * 0.14, H * 0.22) };
            const p1 = { x: W / 2 + (fromLeft ? -1 : 1) * rand(40, 120), y: H * 0.34 };
            const p2 = { x: W / 2 + (fromLeft ? 1 : -1) * rand(10, 60), y: H * 0.5 };
            worms.push({ p0, p1, p2, u: 0, duration: rand(5.5, 7), hp: 5, maxHp: 5, numSegs: 8, segGap: 0.05, segR: 15, exploded: false });
        }

        function spawnWormPair() {
            spawnWorm('left');
            spawnWorm('right');
        }

        function bez(p0, p1, p2, t) {
            const u = 1 - t;
            return { x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x, y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y };
        }

        function wormSegPositions(w) {
            const pts = [];
            for (let i = 0; i < w.numSegs; i++) {
                const t = Math.max(0, Math.min(1, w.u - i * w.segGap));
                pts.push(bez(w.p0, w.p1, w.p2, t));
            }
            return pts;
        }

        // Límite máximo de partículas para rendimiento
        const MAX_PARTICLES = 300;

        function spawnParticles(x, y, color, n, speed) {
            // Limitar partículas si hay demasiadas
            if (particles.length >= MAX_PARTICLES) return;
            const toSpawn = Math.min(n, MAX_PARTICLES - particles.length);
            for (let i = 0; i < toSpawn; i++) {
                const a = Math.random() * Math.PI * 2;
                const s = rand(speed * 0.3, speed);
                const p = getParticle();
                p.x = x;
                p.y = y;
                p.vx = Math.cos(a) * s;
                p.vy = Math.sin(a) * s;
                p.life = rand(0.3, 0.7);
                p.maxLife = 0.7;
                p.color = color;
                p.size = rand(2, 5);
                particles.push(p);
            }
        }

        function spawnPopup(x, y, text, color) {
            const p = getPopup();
            p.x = x;
            p.y = y;
            p.text = text;
            p.color = color;
            p.life = 0.8;
            p.vy = -40;
            popups.push(p);
        }

        function screenShake(mag, time) {
            shakeMag = mag;
            shakeTime = time;
        }

        function tryUltimate() {
            if (state !== 'playing') return;
            if (poopMeter >= POOP_MAX) {
                poopMeter = 0;
                screenShake(10, 0.4);
                spawnPopup(player.x, player.y - 40, '¡MIERDOTA GIGANTE!', '#f4c430');
                bullets.push({
                    x: player.x,
                    y: player.y - 30,
                    vx: 0,
                    vy: -320,
                    dmg: 20,
                    spicy: false,
                    pierce: true,
                    mega: true,
                    r: 48,
                    rot: 0,
                    hitSet: new Set(),
                    trailT: 0
                });
                spawnParticles(player.x, player.y - 30, '#8b5a2b', 40, 320);
            }
        }

        /* ============================ LOOP ============================ */
        let lastT = 0;

        function loop(t) {
            const dt = Math.min((t - lastT) / 1000, 0.033) || 0;
            lastT = t;
            update(dt);
            render(dt);
            syncMusic(); // mantiene la música coherente con el estado del juego
            requestAnimationFrame(loop);
        }

        function update(dt) {
            if (state === 'paused') return;
            if (shakeTime > 0) shakeTime -= dt;
            if (hitFlash > 0) hitFlash -= dt;
            const aliveParticles = [];
            for (const p of particles) {
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.vy += 400 * dt;
                p.life -= dt;
                if (p.life > 0) { aliveParticles.push(p); } else { releaseParticle(p); }
            }
            particles = aliveParticles;

            const alivePopups = [];
            for (const p of popups) {
                p.y += p.vy * dt;
                p.life -= dt;
                if (p.life > 0) { alivePopups.push(p); } else { releasePopup(p); }
            }
            popups = alivePopups;

            if (state !== 'playing') return;

            if (enemySlowT > 0) enemySlowT -= dt;

            updatePlayer(dt);
            updateEnemies(dt);
            updateWorms(dt);
            updateBullets(dt);
            updatePowerUps(dt);
            checkWaveClear(dt);
        }

        function updatePlayer(dt) {
            if (player.dead) return;
            const left = keys['ArrowLeft'] || keys['KeyA'] || moveLeft;
            const right = keys['ArrowRight'] || keys['KeyD'] || moveRight;
            const spd = player.speed * (player.webSlowT > 0 ? 0.45 : 1);
            if (left) player.x -= spd * dt;
            if (right) player.x += spd * dt;
            player.x = Math.max(28, Math.min(W - 28, player.x));
            player.legPhase += dt * (left || right ? 14 : 0);

            if (player.triple > 0) player.triple -= dt;
            if (player.spicy > 0) player.spicy -= dt;
            if (player.invuln > 0) player.invuln -= dt;
            if (player.laserT > 0) player.laserT -= dt;
            if (player.magnetT > 0) player.magnetT -= dt;
            if (player.webSlowT > 0) player.webSlowT -= dt;
            if (player.freezeT > 0) player.freezeT -= dt;

            player.cooldown -= dt;
            const manualFire = (fireHeld || keys['Space']) && canPlayerFire();
            const autoFire = settings.autoFire && isTouch && canPlayerFire();
            const wantsFire = manualFire || autoFire;
            const rate = player.spicy > 0 ? player.fireRate * 0.55 : player.fireRate;
            if (wantsFire && player.cooldown <= 0) {
                player.cooldown = rate;
                firePlayer();
            }
        }

        function firePlayer() {
            playShootSfx();
            const dmg = player.spicy > 0 ? 2 : 1;
            const spicy = player.spicy > 0;
            const pierce = player.laserT > 0;
            if (player.triple > 0) {
                makeBullet(player.x, player.y - 24, -520, -30, dmg, spicy, pierce);
                makeBullet(player.x, player.y - 24, -520, 0, dmg, spicy, pierce);
                makeBullet(player.x, player.y - 24, -520, 30, dmg, spicy, pierce);
            } else {
                makeBullet(player.x, player.y - 24, -560, 0, dmg, spicy, pierce);
            }
        }

        function makeBullet(x, y, vy, vx, dmg, spicy, pierce) {
            const b = getBullet();
            b.x = x;
            b.y = y;
            b.vx = vx;
            b.vy = vy;
            b.dmg = dmg;
            b.spic = spicy;
            b.pierce = pierce;
            b.r = 9;
            b.rot = 0;
            b.hit = false;
            b.mega = false;
            b.trailT = 0;
            b.hitSet = pierce ? new Set() : null;
            bullets.push(b);
        }

        function canPlayerFire() {
            if (isBossWave) {
                const boss = enemies.find(e => e.kind === 'boss');
                return boss ? !boss.entering : true;
            }
            return enemies.every(e => e.entered);
        }

        function updateEnemies(dt) {
            const edt = enemySlowT > 0 ? dt * 0.35 : dt;
            let divingCount = 0;
            for (const e of enemies)
                if (e.diving) divingCount++;
            const formationReady = enemies.every(e => e.kind !== 'fly' || e.entered);
            for (const e of enemies) {
                if (e.kind === 'fly') updateFly(e, dt, edt, divingCount, formationReady);
                else if (e.kind === 'boss') updateBoss(e, edt);
            }
            for (const e of enemies) {
                if (e.hp <= 0 && !e.exploded) {
                    e.exploded = true;
                    onEnemyKilled(e);
                }
            }
            enemies = enemies.filter(e => !(e.hp <= 0));
        }

        function updateFly(e, dt, edt, divingCount, formationReady) {
            // Manejar congelación
            if (e.frozenT > 0) {
                e.frozenT -= dt;
                e.wingPhase += dt * 2; // alas lentas
                return; // Congelado: no se mueve, no dispara
            }

            e.wingPhase += dt * 18;
            if (!e.entered) {
                e.entryDelay -= edt;
                if (e.entryDelay <= 0) {
                    const dx = e.formationX - e.x,
                        dy = e.formationY - e.y;
                    const d = Math.sqrt(dx * dx + dy * dy);
                    const spd = 260;
                    if (d < 6) {
                        e.x = e.formationX;
                        e.y = e.formationY;
                        e.entered = true;
                    } else {
                        e.x += dx / d * spd * edt;
                        e.y += dy / d * spd * edt;
                    }
                }
                return;
            }
            if (e.diving) {
                e.diveT += edt / e.diveDuration;
                if (e.diveT >= 1) {
                    e.diving = false;
                    e.x = e.formationX;
                    e.y = e.formationY;
                } else {
                    const t = e.diveT;
                    const p0 = { x: e.diveStartX, y: e.diveStartY };
                    const p1 = { x: e.diveCP1X, y: e.diveCP1Y };
                    const p2 = { x: e.diveCP2X, y: e.diveCP2Y };
                    const p3 = { x: e.formationX, y: e.formationY - 40 };
                    const u = 1 - t;
                    e.x = u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x;
                    e.y = u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y;
                    if (!e.diveShotDone && t > 0.42) {
                        e.diveShotDone = true;
                        fireEnemyShot(e);
                        if (currentModifier === 'doble') fireEnemyShot(e, 0.28);
                    }
                }
            } else {
                const sway = Math.sin((performance.now() / 1000) + e.formationX * 0.05) * 10;
                e.x = e.formationX + sway;
                e.y = e.formationY;
                e.shootCd -= edt;
                const diveChance = 0.0025 * difficultyFactor();
                if (formationReady && divingCount < 2 && Math.random() < diveChance) {
                    e.diving = true;
                    e.diveT = 0;
                    e.diveShotDone = false;
                    e.diveDuration = rand(2.2, 3.0) / (currentModifier === 'veloz' ? 1.5 : 1);
                    e.diveStartX = e.x;
                    e.diveStartY = e.y;
                    e.diveCP1X = e.x + rand(-90, 90);
                    e.diveCP1Y = H * 0.35;
                    e.diveCP2X = player.x + rand(-60, 60);
                    e.diveCP2Y = H * 0.82;
                }
            }
        }

        function fireEnemyShot(e, spreadOffset) {
            const dx = player.x - e.x,
                dy = player.y - e.y;
            const d = Math.sqrt(dx * dx + dy * dy) || 1;
            const spd = 220;
            let vx = dx / d * spd,
                vy = dy / d * spd;
            if (spreadOffset) {
                const ang = Math.atan2(dy, dx) + spreadOffset;
                vx = Math.cos(ang) * spd;
                vy = Math.sin(ang) * spd;
            }
            const b = getEnemyBullet();
            b.x = e.x;
            b.y = e.y;
            b.vx = vx;
            b.vy = vy;
            b.r = 7;
            b.web = false;
            b.hit = false;
            enemyBullets.push(b);
        }

        function updateBoss(e, dt) {
            e.legPhase += dt * 8;

            // Factor de congelación (afecta movimiento y disparo)
            const freezeFactor = player.freezeT > 0 ? 0.15 : 1;
            const edt = dt * freezeFactor;

            if (e.entering) {
                // Animación de entrada épica
                if (e.introT < e.introDur) {
                    e.introT += dt;
                    const progress = Math.min(1, e.introT / e.introDur);
                    // Ease out bounce
                    const eased = 1 - Math.pow(1 - progress, 3);
                    e.y = -120 + (e.targetY + 120) * eased;
                    // Pequeño shake durante la entrada
                    if (Math.random() < 0.1) screenShake(2, 0.05);
                } else {
                    e.y = e.targetY;
                    e.entering = false;
                    screenShake(8, 0.4);
                    HAPTIC.heavy();
                }
                return;
            }
            e.phase = e.hp <= e.maxHp * 0.5 ? 2 : 1;
            if (e.type === 'wasp') updateWaspBoss(e, edt);
            else if (e.type === 'spider') updateSpiderBoss(e, edt);
            else if (e.type === 'iguana') updateIguanaBoss(e, edt);
            else if (e.type === 'sardine') updateSardineBoss(e, edt);
            else updateBeetleBoss(e, edt);
        }

        function updateBeetleBoss(e, dt) {
            e.x += e.dir * e.speed * dt;
            if (e.x < 70) {
                e.x = 70;
                e.dir = 1;
            }
            if (e.x > W - 70) {
                e.x = W - 70;
                e.dir = -1;
            }
            if (e.phase === 2 && e.speed < 130) e.speed = 130;
            e.shootCd -= dt;
            if (e.shootCd <= 0) {
                const n = e.phase === 2 ? 4 : 3;
                e.shootCd = (e.phase === 2 ? rand(0.6, 0.9) : rand(0.9, 1.4)) / difficultyFactor();
                for (let i = 0; i < n; i++) {
                    const spread = (i - (n - 1) / 2) * 0.32;
                    const dx = player.x - e.x,
                        dy = player.y - e.y;
                    const ang = Math.atan2(dy, dx) + spread;
                    const spd = e.phase === 2 ? 230 : 200;
                    enemyBullets.push({ x: e.x, y: e.y + 30, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, r: 8 });
                }
            }
        }

        function updateWaspBoss(e, dt) {
            e.zigT = (e.zigT || 0) + dt;
            e.x = W / 2 + Math.sin(e.zigT * 1.6) * (W / 2 - 90);
            e.y = e.targetY + Math.sin(e.zigT * 2.4) * 14;
            e.summonCd -= dt;
            if (e.summonCd <= 0) {
                summonBees(e);
                e.summonCd = (e.phase === 2 ? rand(2.2, 3.2) : rand(4, 5.5)) / difficultyFactor();
            }
            if (e.phase === 2) {
                e.shootCd -= dt;
                if (e.shootCd <= 0) {
                    e.shootCd = rand(1.0, 1.5);
                    const dx = player.x - e.x,
                        dy = player.y - e.y;
                    const d = Math.sqrt(dx * dx + dy * dy) || 1;
                    enemyBullets.push({ x: e.x, y: e.y + 20, vx: dx / d * 210, vy: dy / d * 210, r: 7 });
                }
            }
        }

        function updateSpiderBoss(e, dt) {
            e.swayT = (e.swayT || 0) + dt;
            e.x = W / 2 + Math.sin(e.swayT * 0.8) * 60;
            e.shootCd -= dt;
            e.webCd -= dt;
            if (e.shootCd <= 0) {
                e.shootCd = (e.phase === 2 ? rand(0.8, 1.1) : rand(1.2, 1.7)) / difficultyFactor();
                const dx = player.x - e.x,
                    dy = player.y - e.y;
                const d = Math.sqrt(dx * dx + dy * dy) || 1;
                enemyBullets.push({ x: e.x, y: e.y + 30, vx: dx / d * 190, vy: dy / d * 210, r: 7 });
            }
            if (e.webCd <= 0) {
                e.webCd = e.phase === 2 ? rand(2.0, 2.8) : rand(3.0, 4.0);
                const dx = player.x - e.x,
                    dy = player.y - e.y;
                const d = Math.sqrt(dx * dx + dy * dy) || 1;
                enemyBullets.push({ x: e.x, y: e.y + 30, vx: dx / d * 150, vy: dy / d * 150, r: 9, web: true });
            }
        }

        function updateIguanaBoss(e, dt) {
            // Manejar congelación
            if (e.frozenT > 0) {
                e.frozenT -= dt;
                e.tailSwingT = (e.tailSwingT || 0) + dt * 0.5; // cola lenta
                return; // Congelado: no se mueve, no ataca
            }

            // Movimiento lateral lento
            e.x += e.dir * e.speed * dt;
            if (e.x < 80) {
                e.x = 80;
                e.dir = 1;
            }
            if (e.x > W - 80) {
                e.x = W - 80;
                e.dir = -1;
            }

            // Balanceo de cola
            e.tailSwingT = (e.tailSwingT || 0) + dt * 3;

            // Fase 2: más rápido y agresivo
            const isPhase2 = e.phase === 2;
            const speedMult = isPhase2 ? 1.5 : 1;

            // Ataque de lengua
            e.tongueCd -= dt;
            if (e.tongueCd <= 0) {
                e.tongueCd = isPhase2 ? rand(2, 3) : rand(3, 4.5);
                const dx = player.x - e.x;
                const dy = player.y - e.y;
                const ang = Math.atan2(dy, dx);
                // Dispara 3 lenguas en abanico
                for (let i = -1; i <= 1; i++) {
                    const spreadAng = ang + i * 0.25;
                    const spd = isPhase2 ? 280 : 240;
                    enemyBullets.push({
                        x: e.x,
                        y: e.y + 40,
                        vx: Math.cos(spreadAng) * spd,
                        vy: Math.sin(spreadAng) * spd,
                        r: 10,
                        tongue: true,
                        hit: false
                    });
                }
            }

            // Ataque de carga (embestida)
            if (!e.isCharging) {
                e.chargeCd -= dt;
                if (e.chargeCd <= 0) {
                    e.isCharging = true;
                    e.chargeDir = player.x < e.x ? -1 : 1;
                    e.chargeTime = 0;
                    e.chargeDelay = 0.8; // tiempo antes de cargar
                    spawnPopup(e.x, e.y - 60, '¡CUIDADO!', '#e0483e');
                }
            } else {
                e.chargeDelay -= dt;
                if (e.chargeDelay <= 0) {
                    e.chargeTime += dt;
                    const chargeSpeed = isPhase2 ? 450 : 350;
                    e.x += e.chargeDir * chargeSpeed * dt;

                    // Deja rastro de partículas
                    if (Math.random() < 0.3) {
                        spawnParticles(e.x, e.y + 20, '#4a7c2e', 3, 80);
                    }

                    if (e.chargeTime > 1.2 || e.x < 50 || e.x > W - 50) {
                        e.isCharging = false;
                        e.chargeCd = isPhase2 ? rand(4, 5) : rand(6, 8);
                        // Rebote en los bordes
                        if (e.x <= 50) {
                            e.x = 50;
                            e.dir = 1;
                        }
                        if (e.x >= W - 50) {
                            e.x = W - 50;
                            e.dir = -1;
                        }
                        screenShake(6, 0.3);
                    }
                }
            }

            // Disparo normal en fase 2
            if (isPhase2) {
                e.shootCd -= dt;
                if (e.shootCd <= 0) {
                    e.shootCd = rand(1.5, 2.2);
                    const dx = player.x - e.x,
                        dy = player.y - e.y;
                    const d = Math.sqrt(dx * dx + dy * dy) || 1;
                    enemyBullets.push({ x: e.x, y: e.y + 30, vx: dx / d * 180, vy: dy / d * 180, r: 8 });
                }
            }
        }

        function initSardineSchool(e) {
            // Una sola sardina jefe - usa la vida del jefe (baseHp)
            const bossHp = e.maxHp || 40;
            e.sardines = [{
                angle: 0,
                radius: 0,
                offsetX: 0,
                offsetY: 0,
                hp: bossHp,
                maxHp: bossHp,
                alive: true,
                scale: 1.5, // Más grande para ser jefe visible
                frozenT: 0
            }];
        }

        function updateSardineBoss(e, dt) {
            // Una sola sardina jefe que nada y dispara burbujas
            const globalFreeze = player.freezeT > 0;
            const freezeFactor = globalFreeze ? 0.1 : 1;

            const sardine = e.sardines[0];
            if (!sardine || !sardine.alive) return;

            const isPhase2 = e.phase === 2;

            // Actualizar congelación
            if (sardine.frozenT > 0) {
                sardine.frozenT -= dt;
            }

            // Movimiento ondulante de la sardina
            e.schoolPhase += dt * 0.8 * freezeFactor;
            e.schoolOffset = Math.sin(e.schoolPhase) * 100;
            e.x = W / 2 + e.schoolOffset;
            e.y = e.targetY + Math.sin(e.schoolPhase * 1.3) * 25;

            // Ataque 1: Disparo dirigido (igual que otros jefes)
            if (!globalFreeze && sardine.frozenT <= 0) {
                e.shootCd -= dt;
                if (e.shootCd <= 0) {
                    e.shootCd = isPhase2 ? rand(1.2, 1.8) : rand(1.8, 2.5);
                    const n = isPhase2 ? 3 : 2;
                    for (let i = 0; i < n; i++) {
                        const spread = (i - (n - 1) / 2) * 0.28;
                        const dx = player.x - e.x,
                            dy = player.y - e.y;
                        const ang = Math.atan2(dy, dx) + spread;
                        const spd = isPhase2 ? 200 : 170;
                        enemyBullets.push({ x: e.x, y: e.y + 15, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, r: 9 });
                    }
                }

                // Ataque 2: Burbujas (más visibles: radio 12, opacas, sin pulso)
                e.bubbleCd -= dt;
                if (e.bubbleCd <= 0) {
                    e.bubbleCd = isPhase2 ? rand(2.5, 3.5) : rand(3.5, 4.5);
                    for (let i = -1; i <= 1; i++) {
                        const spread = i * 0.3;
                        const dx = player.x - e.x,
                            dy = player.y - e.y;
                        const ang = Math.atan2(dy, dx) + spread;
                        const spd = isPhase2 ? 150 : 120;
                        enemyBullets.push({
                            x: e.x,
                            y: e.y,
                            vx: Math.cos(ang) * spd,
                            vy: Math.sin(ang) * spd,
                            r: 12,
                            bubble: true,
                            hit: false
                        });
                    }
                }
            }

            // Ataque de embestida (carga hacia el jugador)
            if (!globalFreeze && sardine.frozenT <= 0 && !e.isCharging) {
                e.dashCd -= dt;
                if (e.dashCd <= 0) {
                    e.isCharging = true;
                    e.chargeDir = player.x < e.x ? -1 : 1;
                    e.chargeTime = 0;
                    e.chargeDelay = 0.7;
                    spawnPopup(e.x, e.y - 50, '¡EMBESTIDA!', '#5da8ff');
                }
            } else if (e.isCharging) {
                e.chargeDelay -= dt * freezeFactor;
                if (e.chargeDelay <= 0) {
                    e.chargeTime += dt;
                    const dashSpeed = isPhase2 ? 400 : 320;
                    const moveX = e.chargeDir * dashSpeed * dt * freezeFactor;
                    e.x += moveX;

                    // Partículas de agua durante la carga
                    spawnParticles(e.x, e.y, '#5da8ff', 6, 120);

                    if (e.chargeTime > 1.2 || e.x < 60 || e.x > W - 60) {
                        e.isCharging = false;
                        e.dashCd = isPhase2 ? rand(3, 4) : rand(4, 6);
                        if (e.x <= 60) { e.x = 60; }
                        if (e.x >= W - 60) { e.x = W - 60; }
                        screenShake(10, 0.5);
                    }
                }
            }

            // Fase 2: cuando la vida baja al 50%
            if (sardine.hp <= sardine.maxHp * 0.5 && e.phase === 1) {
                e.phase = 2;
                spawnPopup(e.x, e.y - 60, '¡FURIA DE SARDINA!', '#e0483e');
                screenShake(8, 0.4);
            }
        }

        function onEnemyKilled(e) {
            playExplosionSfx();
            const basePts = e.kind === 'boss' ? 500 : (e.type === 'fly3' ? 30 : 15);
            spawnParticles(e.x, e.y, e.kind === 'boss' ? '#6b4423' : '#3a3a3a', e.kind === 'boss' ? 60 : 14, e.kind === 'boss' ? 260 : 160);
            poopMeter = Math.min(POOP_MAX, poopMeter + (e.kind === 'boss' ? 0 : 6));

            // Stats & haptics
            if (e.kind === 'boss') {
                stats.bossesDefeated++;
                stats.enemiesKilled++;
                HAPTIC.success();
                score += basePts;
                spawnPopup(e.x, e.y - 10, '+' + basePts, '#fff8e0');
                checkExtraLife();
                screenShake(14, 0.6);
                spawnPopup(e.x, e.y - 50, '¡DERROTADO!', '#f4c430');
            } else {
                stats.enemiesKilled++;
                HAPTIC.light();
                awardKillScore(basePts, e.x, e.y);
                const dropChance = lives <= 1 ? 0.16 : 0.11;
                if (Math.random() < dropChance) {
                    powerUps.push({ x: e.x, y: e.y, vy: 90, type: pickPowerUpType() });
                }
            }
            saveStats(stats);
        }

        function updateWorms(dt) {
            if (!isBossWave) {
                wormTimer -= dt;
                if (wormTimer <= 0) {
                    if (Math.random() < 0.35) spawnWormPair();
                    else spawnWorm(Math.random() < 0.5 ? 'left' : 'right');
                    wormTimer = rand(6, 9);
                }
            }
            for (const w of worms) w.u += dt / w.duration;
            worms = worms.filter(w => w.u < 1 && w.hp > 0);
        }

        function updateBullets(dt) {
            for (const b of bullets) {
                b.y += b.vy * dt;
                b.x += b.vx * dt;
                b.rot += dt * 6;
                if (b.mega) {
                    b.trailT = (b.trailT || 0) - dt;
                    if (b.trailT <= 0) {
                        b.trailT = 0.03;
                        spawnParticles(b.x, b.y + 22, '#6b4423', 3, 60);
                    }
                }
            }
            const aliveBullets = [];
            for (const b of bullets) {
                if (b.y > -30 && b.x > -30 && b.x < W + 30) { aliveBullets.push(b); } else { releaseBullet(b); }
            }
            bullets = aliveBullets;

            const aliveEnemyBullets = [];
            for (const b of enemyBullets) {
                if (b.frozenT > 0) {
                    b.frozenT -= dt;
                    // Balas congeladas se mueven muy lento
                    b.x += b.vx * dt * 0.05;
                    b.y += b.vy * dt * 0.05;
                } else {
                    b.x += b.vx * dt;
                    b.y += b.vy * dt;
                }
                if (b.y < H + 30 && b.y > -30 && b.x > -30 && b.x < W + 30) { aliveEnemyBullets.push(b); } else { releaseEnemyBullet(b); }
            }
            enemyBullets = aliveEnemyBullets;

            // player bullets vs flies/boss
            for (const b of bullets) {
                for (const e of enemies) {
                    if (e.hp <= 0) continue;
                    if (b.pierce && b.hitSet.has(e)) continue;
                    let hit = false;
                    let hitX = e.x,
                        hitY = e.y;
                    if (e.kind === 'boss' && e.type === 'sardine') {
                        // Colisión con la sardina jefe única
                        const sardine = e.sardines[0];
                        if (sardine && sardine.alive) {
                            const sRad = 28 * sardine.scale + (b.mega ? 30 : 0);
                            if (dist2(b.x, b.y, e.x, e.y) < sRad * sRad) {
                                sardine.hp -= b.dmg;
                                e.hp -= b.dmg; // La vida del jefe baja igual
                                hitX = e.x;
                                hitY = e.y;
                                if (sardine.hp <= 0) {
                                    sardine.alive = false;
                                    spawnParticles(e.x, e.y, '#88b8e8', 20, 180);
                                    spawnPopup(e.x, e.y - 20, '+500', '#5da8ff');
                                    score += 500;
                                    checkExtraLife();
                                } else {
                                    spawnParticles(hitX, hitY, '#5e3a1a', 6, 120);
                                    spawnPopup(hitX, hitY - 20, '-' + b.dmg, '#ffe08a');
                                }
                                hit = true;
                                if (b.pierce) { b.hitSet.add(e); } else { b.hit = true; }
                            }
                        }
                    } else {
                        const rad = (e.kind === 'boss' ? 55 : e.r + 7) + (b.mega ? 30 : 0);
                        if (dist2(b.x, b.y, e.x, e.y) < rad * rad) {
                            e.hp -= b.dmg;
                            spawnParticles(b.x, b.y, '#5e3a1a', 6, 120);
                            if (e.kind === 'boss') spawnPopup(e.x, e.y - 40, '-' + b.dmg, '#ffe08a');
                            if (b.pierce) { b.hitSet.add(e); } else { b.hit = true; }
                        }
                    }
                }
            }
            bullets = bullets.filter(b => !b.hit);

            // player bullets vs worms
            for (const w of worms) {
                if (w.hp <= 0) continue;
                const pts = wormSegPositions(w);
                for (const b of bullets) {
                    if (!b.pierce && b.hit) continue;
                    if (b.pierce && b.hitSet.has(w)) continue;
                    let segHit = false;
                    for (const pt of pts) {
                        const segRad = w.segR + 7 + (b.mega ? 30 : 0);
                        if (dist2(b.x, b.y, pt.x, pt.y) < segRad * segRad) {
                            if (b.pierce) b.hitSet.add(w);
                            else b.hit = true;
                            w.hp--;
                            spawnParticles(pt.x, pt.y, '#6b4423', 10, 140);
                            if (w.hp <= 0 && !w.exploded) {
                                w.exploded = true;
                                playExplosionSfx();
                                poopMeter = Math.min(POOP_MAX, poopMeter + 10);
                                awardKillScore(100, pt.x, pt.y);
                                spawnParticles(pt.x, pt.y, '#4a2e17', 40, 260);
                                screenShake(6, 0.3);
                            } else {
                                spawnPopup(pt.x, pt.y - 10, '-1', '#ffe08a');
                            }
                            segHit = true;
                            break;
                        }
                    }
                    if (segHit && !b.pierce) break;
                }
            }
            const aliveBullets2 = [];
            for (const b of bullets) { if (!b.hit) { aliveBullets2.push(b); } else { releaseBullet(b); } }
            bullets = aliveBullets2;

            // enemy bullets / flies / worms vs player
            if (player.invuln <= 0 && !player.dead) {
                for (const b of enemyBullets) {
                    if (dist2(b.x, b.y, player.x, player.y - 14) < 28 * 28) {
                        b.hit = true;
                        if (b.web) player.webSlowT = 2.5;
                        if (b.tongue) player.webSlowT = Math.max(player.webSlowT, 1.5); // lengua ralentiza
                        if (b.bubble) player.invuln = Math.max(player.invuln, 0.3); // burbuja da inmunidad breve visual
                        hitPlayer();
                        break;
                    }
                }
                const aliveEnemyBullets2 = [];
                for (const b of enemyBullets) { if (!b.hit) { aliveEnemyBullets2.push(b); } else { releaseEnemyBullet(b); } }
                enemyBullets = aliveEnemyBullets2;

                for (const e of enemies) {
                    if (e.kind === 'fly' && e.diving) {
                        if (dist2(e.x, e.y, player.x, player.y - 14) < 28 * 28) {
                            e.hp = 0;
                            hitPlayer();
                        }
                    }
                    if (e.kind === 'boss') {
                        if (e.type === 'sardine') {
                            // Colisión con la sardina jefe única
                            const sardine = e.sardines[0];
                            if (sardine && sardine.alive) {
                                const sRad = 28 * sardine.scale;
                                if (dist2(e.x, e.y, player.x, player.y - 14) < sRad * sRad) {
                                    hitPlayer();
                                }
                            }
                        } else {
                            if (dist2(e.x, e.y + 40, player.x, player.y - 14) < 60 * 60) { hitPlayer(); }
                        }
                    }
                }
                for (const w of worms) {
                    if (w.hp <= 0) continue;
                    const pts = wormSegPositions(w);
                    for (const pt of pts) {
                        if (dist2(pt.x, pt.y, player.x, player.y - 14) < 26 * 26) { hitPlayer(); break; }
                    }
                }
            }
        }

        function hitPlayer() {
            if (player.shield > 0) {
                player.shield--;
                player.invuln = 0.8;
                spawnPopup(player.x, player.y - 40, '¡ESCUDO ROTO!', '#7ac142');
                announceToScreenReader('Escudo roto. Te quedan ' + player.shield + ' escudos.');
                spawnParticles(player.x, player.y - 14, '#7ac142', 16, 180);
                screenShake(4, 0.2);
                return;
            }
            lives--;
            waveHitTaken = true;
            comboCount = 0;
            comboTimer = 0;
            player.invuln = lives <= 1 ? 2.2 : 1.6;
            screenShake(8, 0.35);
            hitFlash = 0.35;
            spawnParticles(player.x, player.y - 14, '#e0483e', 20, 220);
            announceToScreenReader('¡Golpe! Te quedan ' + lives + ' vidas.');
            if (lives <= 0) {
                player.dead = true;
                endGame();
            }
        }

        function updatePowerUps(dt) {
            for (const p of powerUps) {
                if (player.magnetT > 0 && dist2(p.x, p.y, player.x, player.y) < 160 * 160) {
                    const dx = player.x - p.x,
                        dy = player.y - p.y;
                    const d = Math.sqrt(dx * dx + dy * dy) || 1;
                    p.x += dx / d * 260 * dt;
                    p.y += dy / d * 260 * dt;
                } else {
                    p.y += p.vy * dt;
                }
            }
            powerUps = powerUps.filter(p => {
                if (p.y > H + 20) return false;
                if (dist2(p.x, p.y, player.x, player.y - 10) < 30 * 30) {
                    applyPowerUp(p.type);
                    spawnParticles(p.x, p.y, '#f4c430', 16, 150);
                    return false;
                }
                return true;
            });
        }

        function applyPowerUp(type) {
            const messages = {
                triple: '¡Triple disparo activado por 9 segundos!',
                spicy: '¡Disparo picante activado por 8 segundos!',
                shield: '¡Escudo activado!',
                laser: '¡Láser perforante activado por 8 segundos!',
                slow: '¡Enemigos lentos activado por 40 segundos!',
                magnet: '¡Imán activado por 10 segundos!',
                freeze: '¡Congelación activada por 6 segundos!',
                nuke: '¡BOMBA NUCLEAR! ¡Todo destruido!',
                heart: '¡Vida extra!'
            };
            if (type === 'triple') {
                player.triple = 9;
                spawnPopup(player.x, player.y - 40, '¡TRIPLE!', '#5da8ff');
            } else if (type === 'spicy') {
                player.spicy = 8;
                spawnPopup(player.x, player.y - 40, '¡PICANTE!', '#e0483e');
            } else if (type === 'shield') {
                player.shield = Math.min(2, (player.shield || 0) + 1);
                spawnPopup(player.x, player.y - 40, '¡ESCUDO!', '#7ac142');
            } else if (type === 'laser') {
                player.laserT = 8;
                spawnPopup(player.x, player.y - 40, '¡LÁSER!', '#5da8ff');
            } else if (type === 'slow') {
                enemySlowT = 40;
                spawnPopup(player.x, player.y - 40, '¡ENEMIGOS LENTOS!', '#c9b79c');
            } else if (type === 'magnet') {
                player.magnetT = 10;
                spawnPopup(player.x, player.y - 40, '¡IMÁN!', '#f4c430');
            } else if (type === 'freeze') {
                player.freezeT = 6;
                spawnPopup(player.x, player.y - 40, '¡CONGELADO!', '#7ad0ff');
                // Flash de pantalla azul
                hitFlash = 0.5;
                // Congelar todos los enemigos y balas enemigas
                for (const e of enemies) {
                    if (e.kind === 'fly') e.frozenT = 6;
                    else if (e.kind === 'boss') {
                        if (e.type === 'sardine') {
                            for (const s of e.sardines) s.frozenT = 6;
                        } else {
                            e.frozenT = 6;
                        }
                    }
                }
                for (const b of enemyBullets) b.frozenT = 6;
                screenShake(4, 0.3);
            } else if (type === 'nuke') {
                // Destruir todos los enemigos en pantalla
                for (const e of enemies) {
                    if (e.kind === 'fly' && e.hp > 0) {
                        e.hp = 0;
                        spawnParticles(e.x, e.y, '#f4c430', 15, 200);
                        awardKillScore(e.type === 'fly3' ? 30 : 15, e.x, e.y);
                    } else if (e.kind === 'boss') {
                        // Daño masivo al jefe
                        e.hp = Math.max(0, e.hp - 15);
                        spawnParticles(e.x, e.y, '#ff6b5a', 30, 300);
                        spawnPopup(e.x, e.y - 40, '-15', '#ffe08a');
                    }
                }
                // Limpiar balas enemigas
                enemyBullets = [];
                screenShake(20, 0.8);
                // Flash de pantalla rojo
                hitFlash = 0.8;
                spawnPopup(player.x, player.y - 40, '¡NUKE!', '#f4c430');
                spawnParticles(player.x, player.y, '#ff6b5a', 50, 400);
            } else if (type === 'heart') {
                lives = Math.min(MAX_LIVES, lives + 1);
                spawnPopup(player.x, player.y - 40, '+1 VIDA', '#e0483e');
            }
            if (messages[type]) announceToScreenReader(messages[type]);
        }

        function checkWaveClear(dt) {
            if (comboTimer > 0) { comboTimer -= dt; if (comboTimer <= 0) comboCount = 0; }
            if (enemies.length === 0) {
                waveTransitionTimer += dt;
                if (waveTransitionTimer > 1.0) {
                    if (isBossWave) {
                        const defeatedName = BOSS_NAMES[BOSS_TYPES[(world - 1) % BOSS_TYPES.length]];
                        spawnPopup(W / 2, H / 2 - 40, '¡MUNDO ' + world + ' SUPERADO!', '#f4c430');
                        announceToScreenReader(`¡Mundo ${world} superado! ${defeatedName} derrotado.`);
                        world++;
                        wave = 1;
                        buildWave();
                        return;
                    }
                    if (!waveHitTaken) {
                        const bonus = 200 * world;
                        score += bonus;
                        spawnPopup(W / 2, 90, '¡OLEADA PERFECTA! +' + bonus, '#7ac142');
                        announceToScreenReader(`¡Oleada perfecta! Bonificación de ${bonus} puntos.`);
                        checkExtraLife();
                    }
                    wave++;
                    announceToScreenReader(`Oleada ${wave - 1} completada. Iniciando oleada ${wave}.`);
                    buildWave();
                }
            }
        }

        /* ============================ RENDER ============================ */
        function render(dt) {
            ctx.save();
            if (shakeTime > 0) ctx.translate(rand(-shakeMag, shakeMag), rand(-shakeMag, shakeMag));
            drawBackground();
            if (state === 'playing' || state === 'paused') {
                drawPowerUps();
                drawBullets();
                drawWorms();
                drawEnemies();
                drawPlayer();
                drawParticles();
                drawPopups();
                drawHUD();
                if (hitFlash > 0) {
                    ctx.save();
                    ctx.globalAlpha = Math.min(0.5, hitFlash / 0.35 * 0.5);
                    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.75);
                    vg.addColorStop(0, 'rgba(224,72,62,0)');
                    vg.addColorStop(1, 'rgba(224,72,62,0.9)');
                    ctx.fillStyle = vg;
                    ctx.fillRect(0, 0, W, H);
                    ctx.restore();
                }
            }
            ctx.restore();
        }

        function drawBackground() {
            const skyBottom = H * 0.17;
            const g = ctx.createLinearGradient(0, 0, 0, skyBottom);
            g.addColorStop(0, '#6ec6f2');
            g.addColorStop(1, '#a8e0f7');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, W, skyBottom);

            ctx.save();
            ctx.globalAlpha = 0.95;
            ctx.fillStyle = '#ffe27a';
            ctx.beginPath();
            ctx.arc(W - 90, 44, 34, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 0.35;
            ctx.beginPath();
            ctx.arc(W - 90, 44, 50, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            drawCloud(W * 0.14, 30, 1);
            drawCloud(W * 0.34, 22, 0.75);

            ctx.fillStyle = '#3f8f34';
            ctx.beginPath();
            ctx.arc(W - 30, skyBottom + 6, 34, 0, Math.PI * 2);
            ctx.arc(W - 70, skyBottom + 14, 28, 0, Math.PI * 2);
            ctx.arc(W - 10, skyBottom + 18, 26, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#4fa640';
            ctx.beginPath();
            ctx.arc(W - 40, skyBottom, 26, 0, Math.PI * 2);
            ctx.arc(W - 75, skyBottom + 6, 20, 0, Math.PI * 2);
            ctx.fill();

            const grassTop = H * 0.87;
            const clothTop = skyBottom;
            const clothBottom = grassTop;
            ctx.fillStyle = '#efe3c4';
            ctx.fillRect(0, clothTop, W, clothBottom - clothTop);
            const sq = 34;
            for (let y = clothTop; y < clothBottom; y += sq) {
                const row = Math.round((y - clothTop) / sq);
                for (let x = 0; x < W; x += sq) {
                    const col = Math.round(x / sq);
                    if ((row + col) % 2 === 0) {
                        ctx.fillStyle = '#e0605a';
                        ctx.fillRect(x, y, sq, Math.min(sq, clothBottom - y));
                    }
                }
            }
            ctx.strokeStyle = 'rgba(255,255,255,0.25)';
            ctx.lineWidth = 1;
            for (let x = 0; x <= W; x += sq) {
                ctx.beginPath();
                ctx.moveTo(x, clothTop);
                ctx.lineTo(x, clothBottom);
                ctx.stroke();
            }

            const gg = ctx.createLinearGradient(0, grassTop, 0, H);
            gg.addColorStop(0, '#5cb047');
            gg.addColorStop(1, '#3f8f34');
            ctx.fillStyle = gg;
            ctx.fillRect(0, grassTop, W, H - grassTop);
            ctx.fillStyle = '#efe3c4';
            ctx.fillRect(0, grassTop - 4, W, 4);
            ctx.strokeStyle = '#2f7326';
            ctx.lineWidth = 2;
            ctx.lineCap = 'round';
            for (let x = 6; x < W; x += 22) {
                const h = 6 + ((x * 13) % 7);
                ctx.beginPath();
                ctx.moveTo(x, H - 2);
                ctx.lineTo(x - 3, H - 2 - h);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(x, H - 2);
                ctx.lineTo(x + 3, H - 2 - h);
                ctx.stroke();
            }

            drawApple(46, grassTop - 6);
            drawJuiceBox(98, grassTop - 2);
        }

        function drawCloud(x, y, scale) {
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(scale, scale);
            ctx.fillStyle = 'rgba(255,255,255,0.9)';
            ctx.beginPath();
            ctx.arc(0, 0, 14, 0, Math.PI * 2);
            ctx.arc(16, -6, 16, 0, Math.PI * 2);
            ctx.arc(32, 0, 13, 0, Math.PI * 2);
            ctx.arc(16, 7, 15, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        function drawApple(x, y) {
            ctx.save();
            ctx.translate(x, y);
            ctx.fillStyle = '#3f8f34';
            ctx.beginPath();
            ctx.ellipse(6, -72, 5, 10, 0.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#5a3a1e';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(0, -62);
            ctx.quadraticCurveTo(4, -72, 2, -80);
            ctx.stroke();
            ctx.fillStyle = '#d8352c';
            ctx.beginPath();
            ctx.ellipse(0, -38, 30, 32, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#8a1f1a';
            ctx.lineWidth = 2.5;
            ctx.stroke();
            ctx.fillStyle = 'rgba(255,255,255,0.35)';
            ctx.beginPath();
            ctx.ellipse(-11, -50, 7, 12, 0.4, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        function drawJuiceBox(x, y) {
            ctx.save();
            ctx.translate(x, y);
            ctx.fillStyle = '#f4c430';
            ctx.fillRect(-22, -70, 44, 64);
            ctx.strokeStyle = '#8a6a1a';
            ctx.lineWidth = 2.5;
            ctx.strokeRect(-22, -70, 44, 64);
            ctx.fillStyle = '#fff';
            ctx.fillRect(-19, -52, 38, 18);
            ctx.fillStyle = '#2b6fb0';
            ctx.font = 'bold 12px Trebuchet MS';
            ctx.textAlign = 'center';
            ctx.fillText('JUICE', 0, -40);
            ctx.fillStyle = '#d8352c';
            ctx.beginPath();
            ctx.arc(0, -20, 10, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#8a1f1a';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.strokeStyle = '#7fc7e8';
            ctx.lineWidth = 5;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(10, -70);
            ctx.lineTo(14, -88);
            ctx.lineTo(8, -94);
            ctx.stroke();
            ctx.textAlign = 'left';
            ctx.restore();
        }

        function roundRect(x, y, w, h, r) {
            ctx.beginPath();
            ctx.moveTo(x + r, y);
            ctx.arcTo(x + w, y, x + w, y + h, r);
            ctx.arcTo(x + w, y + h, x, y + h, r);
            ctx.arcTo(x, y + h, x, y, r);
            ctx.arcTo(x, y, x + w, y, r);
            ctx.closePath();
        }

        function drawHUD() {
            ctx.save();
            ctx.font = 'bold 20px Trebuchet MS, sans-serif';
            ctx.textBaseline = 'top';
            ctx.lineWidth = 4;
            ctx.strokeStyle = '#2b1b12';
            ctx.fillStyle = '#fff8e0';
            const scoreStr = 'SCORE: ' + String(score).padStart(6, '0');
            ctx.strokeText(scoreStr, 10, 8);
            ctx.fillText(scoreStr, 10, 8);

            let hx = 10;
            for (let i = 0; i < MAX_LIVES; i++) {
                ctx.fillStyle = i < lives ? '#e0483e' : 'rgba(255,255,255,0.25)';
                ctx.font = '20px sans-serif';
                ctx.fillText('❤', hx, 32);
                hx += 24;
            }

            if (comboCount >= 3) {
                const mult = comboMultiplier(comboCount);
                const comboBarW = 120,
                    comboBarH = 10;
                const comboX = 10,
                    comboY = 50;
                // Fondo barra combo
                ctx.fillStyle = 'rgba(0,0,0,0.4)';
                roundRect(comboX - 2, comboY - 2, comboBarW + 4, comboBarH + 4, 5);
                ctx.fill();
                ctx.fillStyle = '#1a1a2e';
                roundRect(comboX, comboY, comboBarW, comboBarH, 4);
                ctx.fill();
                // Progreso combo (se reinicia al llegar a 10)
                const comboProgress = Math.min(1, (comboCount % 10) / 10);
                const comboGrad = ctx.createLinearGradient(comboX, 0, comboX + comboBarW, 0);
                comboGrad.addColorStop(0, '#5da8ff');
                comboGrad.addColorStop(1, '#00f5d4');
                ctx.fillStyle = comboGrad;
                roundRect(comboX, comboY, comboBarW * comboProgress, comboBarH, 4);
                ctx.fill();
                // Texto combo
                ctx.font = 'bold 13px Trebuchet MS';
                ctx.fillStyle = '#5da8ff';
                ctx.strokeStyle = '#2b1b12';
                ctx.lineWidth = 3;
                ctx.strokeText('COMBO x' + mult, comboX, comboY - 4);
                ctx.fillText('COMBO x' + mult, comboX, comboY - 4);
                // Contador
                ctx.font = '11px Trebuchet MS';
                ctx.fillStyle = '#a8d0ff';
                ctx.fillText(comboCount + ' / 10', comboX + comboBarW + 8, comboY + 7);
            }

            ctx.font = 'bold 20px Trebuchet MS, sans-serif';
            const lvlStr = 'MUNDO ' + world + '-' + (isBossWave ? 'B' : wave);
            const wtxt = ctx.measureText(lvlStr).width;
            ctx.strokeStyle = '#2b1b12';
            ctx.fillStyle = '#fff8e0';
            ctx.strokeText(lvlStr, W - wtxt - 10, 8);
            ctx.fillText(lvlStr, W - wtxt - 10, 8);

            const barW = 110,
                barH = 16,
                bx = W - barW - 12,
                by = H - 30;
            ctx.fillStyle = 'rgba(0,0,0,0.35)';
            roundRect(bx - 4, by - 4, barW + 8, barH + 22, 8);
            ctx.fill();
            ctx.fillStyle = '#3a2413';
            roundRect(bx, by, barW, barH, 8);
            ctx.fill();
            const pct = poopMeter / POOP_MAX;
            const grad = ctx.createLinearGradient(bx, 0, bx + barW, 0);
            grad.addColorStop(0, '#c98a3a');
            grad.addColorStop(1, pct >= 1 ? '#f4c430' : '#8b5a2b');
            ctx.fillStyle = grad;
            roundRect(bx, by, barW * pct, barH, 8);
            ctx.fill();
            ctx.font = 'bold 11px Trebuchet MS';
            ctx.fillStyle = '#fff8e0';
            ctx.textAlign = 'center';
            ctx.fillText(pct >= 1 ? '¡PODER LISTO!' : 'PODER CAGADA', bx + barW / 2, by + barH + 4);
            ctx.textAlign = 'left';
            ctx.font = '18px sans-serif';
            ctx.fillText('💩', bx - 2, by - 24);

            const boss = enemies.find(e => e.kind === 'boss');
            if (boss) {
                const bw = W - 60,
                    bh = 14,
                    bbx = 30,
                    bby = 52;
                ctx.fillStyle = 'rgba(0,0,0,0.4)';
                roundRect(bbx - 3, bby - 3, bw + 6, bh + 6, 7);
                ctx.fill();
                ctx.fillStyle = '#3a1a10';
                roundRect(bbx, bby, bw, bh, 6);
                ctx.fill();
                const hp = Math.max(0, boss.hp / boss.maxHp);
                let bossLabel = BOSS_NAMES[boss.type] || 'JEFE';
                ctx.fillStyle = hp > 0.4 ? '#7ac142' : '#e0483e';
                roundRect(bbx, bby, bw * hp, bh, 6);
                ctx.fill();
                ctx.font = 'bold 11px Trebuchet MS';
                ctx.fillStyle = '#fff8e0';
                ctx.textAlign = 'center';
                ctx.fillText(bossLabel, W / 2, bby - 14);
                ctx.textAlign = 'left';
            }

            // iconos de power-ups activos
            let ix = W - 14,
                iy = 32;
            ctx.font = '16px sans-serif';
            ctx.textAlign = 'right';
            if (player.shield > 0) {
                ctx.fillText('🍃x' + player.shield, ix, iy);
                iy += 20;
            }
            if (player.laserT > 0) {
                ctx.fillText('⚡' + Math.ceil(player.laserT) + 's', ix, iy);
                iy += 20;
            }
            if (player.magnetT > 0) {
                ctx.fillText('🧲' + Math.ceil(player.magnetT) + 's', ix, iy);
                iy += 20;
            }
            if (enemySlowT > 0) {
                ctx.fillText('🐌' + Math.ceil(enemySlowT) + 's', ix, iy);
                iy += 20;
            }
            if (player.freezeT > 0) {
                ctx.fillText('❄️' + Math.ceil(player.freezeT) + 's', ix, iy);
                iy += 20;
            }
            ctx.textAlign = 'left';
            ctx.restore();
        }

        function drawPlayer() {
            if (state !== 'playing') return;
            ctx.save();
            ctx.translate(player.x, player.y);
            if (player.invuln > 0 && Math.floor(player.invuln * 14) % 2 === 0) { ctx.restore(); return; }

            const OUT = '#1a0f08';
            const legSwing = Math.sin(player.legPhase) * 6;
            ctx.strokeStyle = OUT;
            ctx.lineWidth = 2.6;
            ctx.lineCap = 'round';
            const legs = [
                [-9, 10, -18 + legSwing, 21],
                [9, 10, 18 - legSwing, 21],
                [-8, 3, -20 - legSwing, 9],
                [8, 3, 20 + legSwing, 9],
                [-7, -3, -19 + legSwing, -9],
                [7, -3, 19 - legSwing, -9]
            ];
            for (const [x1, y1, x2, y2] of legs) {
                ctx.beginPath();
                ctx.moveTo(x1, y1);
                ctx.lineTo(x2, y2);
                ctx.stroke();
            }

            ctx.fillStyle = '#ea5232';
            ctx.beginPath();
            ctx.ellipse(0, 15, 15, 13, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 3;
            ctx.strokeStyle = OUT;
            ctx.stroke();
            ctx.fillStyle = 'rgba(255,255,255,0.3)';
            ctx.beginPath();
            ctx.ellipse(-6, 8, 4.5, 7, 0.3, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#f05c3c';
            ctx.beginPath();
            ctx.ellipse(0, -1, 8.5, 7.5, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 2.6;
            ctx.strokeStyle = OUT;
            ctx.stroke();

            ctx.fillStyle = '#f05c3c';
            ctx.beginPath();
            ctx.ellipse(0, -16, 13.5, 12.5, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 3;
            ctx.strokeStyle = OUT;
            ctx.stroke();
            ctx.fillStyle = 'rgba(255,255,255,0.25)';
            ctx.beginPath();
            ctx.ellipse(-5, -21, 4, 3.4, 0.3, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = OUT;
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(-6, -25);
            ctx.quadraticCurveTo(-17, -35, -12, -43);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(6, -25);
            ctx.quadraticCurveTo(17, -35, 12, -43);
            ctx.stroke();
            ctx.fillStyle = OUT;
            ctx.beginPath();
            ctx.arc(-12, -43, 2.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(12, -43, 2.6, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.ellipse(-6, -18, 6.4, 7.2, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.ellipse(6, -18, 6.4, 7.2, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = OUT;
            ctx.beginPath();
            ctx.ellipse(-6, -18, 6.4, 7.2, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.ellipse(6, -18, 6.4, 7.2, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = OUT;
            ctx.beginPath();
            ctx.arc(-5.3, -17, 2.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(7.3, -17, 2.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.arc(-6.6, -19.2, 1.1, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(6, -19.2, 1.1, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = OUT;
            ctx.lineWidth = 1.8;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(-11, -25);
            ctx.lineTo(-3, -24);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(11, -25);
            ctx.lineTo(3, -24);
            ctx.stroke();

            ctx.fillStyle = OUT;
            ctx.beginPath();
            ctx.ellipse(0, -8, 3.6, 2.8, 0, 0, Math.PI * 2);
            ctx.fill();

            if (player.spicy > 0) {
                ctx.font = '16px sans-serif';
                ctx.fillText('🌶️', -30, -6);
            }
            if (player.triple > 0) {
                ctx.font = 'bold 12px Trebuchet MS';
                ctx.fillStyle = '#5da8ff';
                ctx.fillText('x3', 18, -32);
            }
            if (player.shield > 0) {
                ctx.strokeStyle = 'rgba(122,193,66,0.8)';
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.arc(0, 0, 30, 0, Math.PI * 2);
                ctx.stroke();
            }
            if (player.webSlowT > 0) {
                ctx.font = '14px sans-serif';
                ctx.fillText('🕸️', 24, 10);
            }

            // Efecto visual de congelación en el jugador
            if (player.freezeT > 0) {
                ctx.globalAlpha = 0.4 + Math.sin(performance.now() / 80) * 0.2;
                ctx.strokeStyle = '#7ad0ff';
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.arc(0, 0, 38, 0, Math.PI * 2);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(0, 0, 44, 0, Math.PI * 2);
                ctx.stroke();
                // Partículas de hielo alrededor
                for (let i = 0; i < 6; i++) {
                    const ang = (i / 6) * Math.PI * 2 + performance.now() / 400;
                    const r = 35 + Math.sin(performance.now() / 150 + i) * 5;
                    ctx.beginPath();
                    ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
                    ctx.lineTo(Math.cos(ang) * (r + 10), Math.sin(ang) * (r + 10));
                    ctx.stroke();
                }
                ctx.globalAlpha = 1;
            }

            ctx.restore();
        }

        function drawFly(e) {
            ctx.save();
            ctx.translate(e.x, e.y);
            const OUT = '#1a0f08';
            const flap = Math.sin(e.wingPhase) * 0.7;
            let bodyA, bodyB, eyeColor, angry, simple;
            if (e.type === 'fly1') {
                bodyA = '#7d8896';
                bodyB = '#4a5260';
                eyeColor = '#1a0f08';
                angry = false;
                simple = true;
            } else if (e.type === 'fly2') {
                bodyA = '#f6c62e';
                bodyB = '#241a10';
                eyeColor = '#d4241c';
                angry = true;
                simple = false;
            } else {
                bodyA = '#e07a2a';
                bodyB = '#241a10';
                eyeColor = '#ff3b2f';
                angry = true;
                simple = false;
            }

            ctx.fillStyle = 'rgba(225,240,255,0.65)';
            ctx.strokeStyle = 'rgba(255,255,255,0.8)';
            ctx.lineWidth = 1;
            ctx.save();
            ctx.rotate(flap * 0.3);
            ctx.beginPath();
            ctx.ellipse(-13, -3, 11.5, 5.8, 0.3, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
            ctx.save();
            ctx.rotate(-flap * 0.3);
            ctx.beginPath();
            ctx.ellipse(13, -3, 11.5, 5.8, -0.3, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();

            ctx.fillStyle = bodyA;
            ctx.beginPath();
            ctx.ellipse(0, 3, 11.5, 10, 0, 0, Math.PI * 2);
            ctx.fill();
            if (!simple) {
                ctx.fillStyle = bodyB;
                ctx.fillRect(-11.5, -2.2, 23, 3.6);
                ctx.fillRect(-11.5, 5, 23, 3.6);
            }
            ctx.lineWidth = 2.2;
            ctx.strokeStyle = OUT;
            ctx.stroke();
            ctx.fillStyle = 'rgba(255,255,255,0.3)';
            ctx.beginPath();
            ctx.ellipse(-4, -1, 3, 4.5, 0.3, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = simple ? bodyA : bodyB;
            ctx.beginPath();
            ctx.arc(0, -8, 7.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = OUT;
            ctx.stroke();

            ctx.strokeStyle = OUT;
            ctx.lineWidth = 2;
            ctx.lineCap = 'round';
            if (angry) {
                ctx.beginPath();
                ctx.moveTo(-8.5, -14);
                ctx.lineTo(-2, -11);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(8.5, -14);
                ctx.lineTo(2, -11);
                ctx.stroke();
            } else {
                ctx.beginPath();
                ctx.arc(-3.5, -15, 3, 3.6, 5.8);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(3.5, -15, 3, 3.6, 5.8);
                ctx.stroke();
            }

            ctx.fillStyle = simple ? '#fff' : eyeColor;
            ctx.beginPath();
            ctx.arc(-3.6, -9, 3.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(3.6, -9, 3.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 1.4;
            ctx.strokeStyle = OUT;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(-3.6, -9, 3.5, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(3.6, -9, 3.5, 0, Math.PI * 2);
            ctx.stroke();
            if (simple) {
                ctx.fillStyle = OUT;
                ctx.beginPath();
                ctx.arc(-3.6, -9, 1.7, 0, Math.PI * 2);
                ctx.fill();
                ctx.beginPath();
                ctx.arc(3.6, -9, 1.7, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.fillStyle = 'rgba(255,255,255,0.7)';
            ctx.beginPath();
            ctx.arc(-4.6, -10, 1, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(2.6, -10, 1, 0, Math.PI * 2);
            ctx.fill();

            if (e.hp > 1) {
                ctx.strokeStyle = 'rgba(255,255,255,0.6)';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.arc(0, 3, 11, -2.4, -0.6);
                ctx.stroke();
            }

            // Efecto visual de congelación
            if (e.frozenT > 0) {
                ctx.globalAlpha = 0.4 + Math.sin(performance.now() / 100) * 0.2;
                ctx.fillStyle = '#7ad0ff';
                ctx.beginPath();
                ctx.arc(0, -5, 20, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = '#fff';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(0, -5, 22, 0, Math.PI * 2);
                ctx.stroke();
                // Cristales de hielo
                for (let i = 0; i < 6; i++) {
                    const ang = (i / 6) * Math.PI * 2 + performance.now() / 500;
                    const r = 18 + Math.sin(performance.now() / 200 + i) * 4;
                    ctx.beginPath();
                    ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r - 5);
                    ctx.lineTo(Math.cos(ang) * (r + 8), Math.sin(ang) * (r + 8) - 5);
                    ctx.stroke();
                }
                ctx.globalAlpha = 1;
            }

            ctx.restore();
        }

        function drawBoss(e) {
            // Efecto de entrada épica
            if (e.entering && e.introT < e.introDur) {
                ctx.save();
                const progress = e.introT / e.introDur;
                const alpha = 1 - progress * 0.5;
                ctx.globalAlpha = alpha;
                ctx.shadowColor = '#f4c430';
                ctx.shadowBlur = 30 * (1 - progress);
                if (e.type === 'wasp') drawWaspBoss(e);
                else if (e.type === 'spider') drawSpiderBoss(e);
                else if (e.type === 'iguana') drawIguanaBoss(e);
                else if (e.type === 'sardine') drawSardineBoss(e);
                else drawBeetleBoss(e);
                ctx.restore();
                // Anillo de choque
                ctx.save();
                ctx.strokeStyle = `rgba(244,196,48,${1 - progress})`;
                ctx.lineWidth = 4;
                ctx.beginPath();
                ctx.arc(e.x, e.y, 50 + progress * 200, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
            } else {
                if (e.type === 'wasp') drawWaspBoss(e);
                else if (e.type === 'spider') drawSpiderBoss(e);
                else if (e.type === 'iguana') drawIguanaBoss(e);
                else if (e.type === 'sardine') drawSardineBoss(e);
                else drawBeetleBoss(e);
            }
        }

        function drawWaspBoss(e) {
            ctx.save();
            ctx.translate(e.x, e.y);
            const OUT = '#150c06';
            const flap = Math.sin(e.legPhase * 2) * 0.5;
            ctx.fillStyle = 'rgba(225,240,255,0.6)';
            ctx.strokeStyle = 'rgba(255,255,255,0.8)';
            ctx.lineWidth = 1.5;
            ctx.save();
            ctx.rotate(flap * 0.4);
            ctx.beginPath();
            ctx.ellipse(-40, -10, 30, 14, 0.3, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
            ctx.save();
            ctx.rotate(-flap * 0.4);
            ctx.beginPath();
            ctx.ellipse(40, -10, 30, 14, -0.3, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
            ctx.fillStyle = '#241a10';
            ctx.beginPath();
            ctx.ellipse(0, 20, 34, 26, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#f6c62e';
            for (let i = -1; i <= 1; i++) {
                ctx.beginPath();
                ctx.ellipse(0, 20 + i * 14, 30 - Math.abs(i) * 6, 7, 0, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.lineWidth = 4;
            ctx.strokeStyle = OUT;
            ctx.beginPath();
            ctx.ellipse(0, 20, 34, 26, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = '#f6c62e';
            ctx.beginPath();
            ctx.ellipse(0, -14, 26, 22, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 3.5;
            ctx.strokeStyle = OUT;
            ctx.stroke();
            ctx.fillStyle = '#d4241c';
            ctx.beginPath();
            ctx.ellipse(-11, -18, 7, 9, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.ellipse(11, -18, 7, 9, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = OUT;
            ctx.stroke();
            ctx.fillStyle = '#f4c430';
            ctx.beginPath();
            ctx.moveTo(-14, -34);
            ctx.lineTo(0, -48);
            ctx.lineTo(14, -34);
            ctx.closePath();
            ctx.fill();
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = OUT;
            ctx.stroke();
            ctx.fillStyle = '#3a2413';
            ctx.beginPath();
            ctx.moveTo(-6, 46);
            ctx.lineTo(0, 60);
            ctx.lineTo(6, 46);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }

        function drawSpiderBoss(e) {
            ctx.save();
            ctx.translate(e.x, e.y);
            const OUT = '#150c06';
            const legSwing = Math.sin(e.legPhase) * 10;
            ctx.strokeStyle = OUT;
            ctx.lineWidth = 5;
            ctx.lineCap = 'round';
            for (let i = 0; i < 4; i++) {
                const yOff = (i - 1.5) * 13;
                ctx.beginPath();
                ctx.moveTo(-20, yOff * 0.5);
                ctx.lineTo(-60, yOff + legSwing * (i % 2 ? 1 : -1));
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(20, yOff * 0.5);
                ctx.lineTo(60, yOff - legSwing * (i % 2 ? 1 : -1));
                ctx.stroke();
            }
            ctx.fillStyle = '#2b1b12';
            ctx.beginPath();
            ctx.ellipse(0, 16, 36, 30, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 4;
            ctx.strokeStyle = OUT;
            ctx.stroke();
            ctx.fillStyle = '#d4241c';
            ctx.beginPath();
            ctx.moveTo(0, 4);
            ctx.lineTo(8, 18);
            ctx.lineTo(0, 32);
            ctx.lineTo(-8, 18);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#4a2e17';
            ctx.beginPath();
            ctx.ellipse(0, -20, 22, 18, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 3.5;
            ctx.strokeStyle = OUT;
            ctx.stroke();
            ctx.fillStyle = '#fff';
            for (let i = -1; i <= 1; i++) {
                ctx.beginPath();
                ctx.arc(-10 + i * 8, -24, 3, 0, Math.PI * 2);
                ctx.fill();
                ctx.beginPath();
                ctx.arc(10 - i * 8, -24, 3, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.fillStyle = OUT;
            for (let i = -1; i <= 1; i++) {
                ctx.beginPath();
                ctx.arc(-10 + i * 8, -24, 1.3, 0, Math.PI * 2);
                ctx.fill();
                ctx.beginPath();
                ctx.arc(10 - i * 8, -24, 1.3, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }

        function drawBeetleBoss(e) {
            ctx.save();
            ctx.translate(e.x, e.y);
            const OUT = '#150c06';
            const legSwing = Math.sin(e.legPhase) * 8;
            ctx.strokeStyle = OUT;
            ctx.lineWidth = 5;
            ctx.lineCap = 'round';
            for (let i = -1; i <= 1; i++) {
                ctx.beginPath();
                ctx.moveTo(-38, i * 15);
                ctx.lineTo(-62, i * 15 + legSwing * (i || 1));
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(38, i * 15);
                ctx.lineTo(62, i * 15 - legSwing * (i || 1));
                ctx.stroke();
            }
            ctx.fillStyle = '#3a271a';
            ctx.beginPath();
            ctx.ellipse(0, 2, 54, 37, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 4.5;
            ctx.strokeStyle = OUT;
            ctx.stroke();
            ctx.fillStyle = '#4d3624';
            ctx.beginPath();
            ctx.ellipse(-4, -8, 34, 20, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = OUT;
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(0, -32);
            ctx.lineTo(0, 32);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-40, 4);
            ctx.lineTo(40, 4);
            ctx.stroke();
            ctx.fillStyle = 'rgba(255,255,255,0.18)';
            ctx.beginPath();
            ctx.ellipse(-16, -16, 16, 9, -0.3, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#e9d6ad';
            ctx.beginPath();
            ctx.ellipse(-42, 2, 15, 15, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 3;
            ctx.strokeStyle = OUT;
            ctx.stroke();
            ctx.strokeStyle = OUT;
            ctx.lineWidth = 5;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(-52, -6);
            ctx.lineTo(-64, -12);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-52, 10);
            ctx.lineTo(-64, 16);
            ctx.stroke();
            ctx.strokeStyle = OUT;
            ctx.lineWidth = 3;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(-50, -6);
            ctx.lineTo(-38, -2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-50, 10);
            ctx.lineTo(-38, 7);
            ctx.stroke();
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.arc(-44, -1, 4.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(-44, 8, 4.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#d4241c';
            ctx.beginPath();
            ctx.arc(-43, 0, 2.4, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(-43, 9, 2.4, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        function drawIguanaBoss(e) {
            ctx.save();
            ctx.translate(e.x, e.y);
            const OUT = '#150c06';
            const tailSwing = Math.sin(e.tailSwingT) * 15;
            const isCharging = e.isCharging;
            const chargeGlow = isCharging ? Math.sin(performance.now() / 50) * 0.5 + 0.5 : 0;

            // Cola (se mueve)
            ctx.strokeStyle = OUT;
            ctx.lineWidth = 6;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(40, 10);
            ctx.quadraticCurveTo(40 + tailSwing, 20, 70 + tailSwing, 30);
            ctx.quadraticCurveTo(80 + tailSwing, 25, 85 + tailSwing, 10);
            ctx.stroke();
            // Escamas en la cola
            ctx.fillStyle = '#3a7c2e';
            for (let i = 0; i < 4; i++) {
                const t = i / 3;
                const tx = 40 + t * 45 + tailSwing * t;
                const ty = 10 + t * 20;
                ctx.beginPath();
                ctx.ellipse(tx, ty, 8 - t * 3, 6 - t * 2, t * 0.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = OUT;
                ctx.lineWidth = 1.5;
                ctx.stroke();
            }

            // Cuerpo principal
            ctx.fillStyle = isCharging ? '#2d8a20' : '#4a7c2e';
            if (chargeGlow > 0) {
                ctx.shadowColor = '#f4c430';
                ctx.shadowBlur = 20 * chargeGlow;
            }
            ctx.beginPath();
            ctx.ellipse(0, 10, 50, 35, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 4;
            ctx.strokeStyle = OUT;
            ctx.stroke();

            // Patrón de rayas en el cuerpo
            ctx.fillStyle = '#3a5a2a';
            for (let i = -2; i <= 2; i++) {
                ctx.beginPath();
                ctx.ellipse(i * 12, 10, 8, 20, 0.3, 0, Math.PI * 2);
                ctx.fill();
            }

            // Cresta dorsal
            ctx.fillStyle = '#2d6b1e';
            ctx.beginPath();
            ctx.moveTo(-30, -20);
            for (let x = -30; x <= 30; x += 10) {
                ctx.lineTo(x, -30 + Math.sin(e.tailSwingT + x * 0.2) * 5);
            }
            ctx.lineTo(30, -20);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = OUT;
            ctx.lineWidth = 2;
            ctx.stroke();

            // Cabeza
            ctx.fillStyle = isCharging ? '#3a8a2a' : '#5a9c3e';
            ctx.beginPath();
            ctx.ellipse(-45, -5, 28, 22, -0.3, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 3.5;
            ctx.strokeStyle = OUT;
            ctx.stroke();

            // Hocico
            ctx.fillStyle = '#3a5a2a';
            ctx.beginPath();
            ctx.ellipse(-62, -2, 14, 10, -0.3, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = OUT;
            ctx.lineWidth = 2;
            ctx.stroke();

            // Ojos
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.arc(-52, -12, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(-38, -12, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = OUT;
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.fillStyle = '#d4241c';
            const pupilOffset = isCharging ? 2 : 0;
            ctx.beginPath();
            ctx.arc(-52 + pupilOffset, -11, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(-38 + pupilOffset, -11, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.arc(-50 + pupilOffset, -13, 1.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(-36 + pupilOffset, -13, 1.5, 0, Math.PI * 2);
            ctx.fill();

            // Lengua (si está atacando)
            if (e.tongueCd > 2.5) { // recargando = lengua visible
                ctx.fillStyle = '#e0483e';
                ctx.beginPath();
                ctx.moveTo(-62, 4);
                ctx.quadraticCurveTo(-70, 10 + Math.sin(e.tailSwingT * 5) * 5, -75, 18);
                ctx.quadraticCurveTo(-70, 25, -62, 10);
                ctx.fill();
                ctx.strokeStyle = OUT;
                ctx.lineWidth = 1.5;
                ctx.stroke();
            }

            // Patas
            ctx.strokeStyle = OUT;
            ctx.lineWidth = 4;
            ctx.lineCap = 'round';
            const legSwing = Math.sin(e.legPhase) * 8;
            // Patas delanteras
            ctx.beginPath();
            ctx.moveTo(-30, 25);
            ctx.lineTo(-45, 45 + legSwing);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-15, 30);
            ctx.lineTo(-25, 50 - legSwing);
            ctx.stroke();
            // Patas traseras
            ctx.beginPath();
            ctx.moveTo(20, 25);
            ctx.lineTo(10, 45 - legSwing);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(35, 30);
            ctx.lineTo(50, 50 + legSwing);
            ctx.stroke();

            // Efecto de carga
            if (isCharging) {
                ctx.strokeStyle = `rgba(244,196,48,${0.5 + chargeGlow*0.5})`;
                ctx.lineWidth = 3 + chargeGlow * 3;
                ctx.beginPath();
                ctx.arc(-45, 10, 40 + chargeGlow * 10, 0, Math.PI * 2);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(-45, 10, 60 + chargeGlow * 15, 0, Math.PI * 2);
                ctx.stroke();
            }

            // Efecto visual de congelación
            // El jefe puede tener frozenT si fue afectado por el power-up freeze
            if (e.frozenT > 0) {
                ctx.globalAlpha = 0.35 + Math.sin(performance.now() / 100) * 0.15;
                ctx.fillStyle = '#7ad0ff';
                ctx.beginPath();
                ctx.ellipse(0, 10, 60, 45, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = '#fff';
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.ellipse(0, 10, 65, 50, 0, 0, Math.PI * 2);
                ctx.stroke();
                // Cristales de hielo en el cuerpo
                for (let i = 0; i < 8; i++) {
                    const ang = (i / 8) * Math.PI * 2 + performance.now() / 400;
                    const r = 55 + Math.sin(performance.now() / 200 + i) * 8;
                    const x = Math.cos(ang) * r;
                    const y = Math.sin(ang) * r * 0.7 + 10;
                    ctx.beginPath();
                    ctx.moveTo(x, y);
                    ctx.lineTo(x + Math.cos(ang) * 15, y + Math.sin(ang) * 15);
                    ctx.stroke();
                }
                // Ojos congelados
                ctx.fillStyle = 'rgba(122,208,255,0.8)';
                ctx.beginPath();
                ctx.arc(-52, -12, 8, 0, Math.PI * 2);
                ctx.fill();
                ctx.beginPath();
                ctx.arc(-38, -12, 8, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 1;
            }

            ctx.restore();
        }

        function drawSardineBoss(e) {
            ctx.save();
            ctx.translate(e.x, e.y);
            const OUT = '#1a3a4a';
            const sardine = e.sardines[0];
            if (!sardine || !sardine.alive) { ctx.restore(); return; }

            const scale = sardine.scale;
            const isCharging = e.isCharging;
            const chargeGlow = isCharging ? Math.sin(performance.now() / 50) * 0.5 + 0.5 : 0;
            const isFrozen = sardine.frozenT > 0;

            // Efecto de agua de fondo
            ctx.globalAlpha = 0.15;
            ctx.fillStyle = '#5da8ff';
            ctx.beginPath();
            ctx.ellipse(0, 0, 100 * scale, 60 * scale, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;

            ctx.save();
            ctx.scale(scale, scale);

            // Cuerpo de sardina grande (jefe)
            const bodyGrad = ctx.createLinearGradient(-35, -14, 35, 14);
            bodyGrad.addColorStop(0, '#d8e8f8');
            bodyGrad.addColorStop(0.3, '#a8c8e8');
            bodyGrad.addColorStop(0.7, '#88b8e8');
            bodyGrad.addColorStop(1, '#68a8d8');

            ctx.fillStyle = bodyGrad;
            ctx.beginPath();
            ctx.ellipse(0, 0, 35, 14, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#4a7a9a';
            ctx.lineWidth = 2;
            ctx.stroke();

            // Escamas (líneas onduladas)
            ctx.strokeStyle = 'rgba(74,122,154,0.5)';
            ctx.lineWidth = 1.2;
            for (let i = -2; i <= 2; i++) {
                ctx.beginPath();
                ctx.moveTo(-32, i * 5);
                ctx.quadraticCurveTo(0, i * 5 + Math.sin(e.schoolPhase * 4 + i) * 3, 32, i * 5);
                ctx.stroke();
            }

            // Línea lateral brillante
            ctx.strokeStyle = 'rgba(140,200,240,0.8)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(-35, 0);
            ctx.lineTo(35, 0);
            ctx.stroke();

            // Ojo grande de jefe
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.arc(-28, -4, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#1a3a4a';
            ctx.beginPath();
            ctx.arc(-27, -5, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.arc(-28.5, -5.5, 1.5, 0, Math.PI * 2);
            ctx.fill();

            // Aleta dorsal grande
            ctx.fillStyle = 'rgba(100,180,220,0.9)';
            ctx.beginPath();
            ctx.moveTo(-10, -14);
            ctx.lineTo(0, -28);
            ctx.lineTo(10, -14);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = '#4a7a9a';
            ctx.lineWidth = 1.5;
            ctx.stroke();

            // Aleta caudal (cola) grande y dividida
            ctx.fillStyle = bodyGrad;
            ctx.beginPath();
            ctx.moveTo(32, 0);
            ctx.lineTo(50, -12);
            ctx.lineTo(50, 12);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = '#4a7a9a';
            ctx.lineWidth = 1.5;
            ctx.stroke();

            // Aletas pectorales
            ctx.fillStyle = 'rgba(100,180,220,0.7)';
            ctx.beginPath();
            ctx.ellipse(-5, 6, 12, 6, 0.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.ellipse(-5, -6, 12, 6, -0.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#4a7a9a';
            ctx.lineWidth = 1;
            ctx.stroke();

            // Efecto de carga
            if (isCharging) {
                ctx.strokeStyle = `rgba(93,168,255,${0.6 + chargeGlow*0.4})`;
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.arc(0, 0, 38 + chargeGlow * 10, 0, Math.PI * 2);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(0, 0, 50 + chargeGlow * 15, 0, Math.PI * 2);
                ctx.stroke();
            }

            // Efecto visual de congelación
            if (isFrozen) {
                ctx.globalAlpha = 0.4 + Math.sin(performance.now() / 100) * 0.2;
                ctx.strokeStyle = '#7ad0ff';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(0, 0, 42, 0, Math.PI * 2);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(0, 0, 50, 0, Math.PI * 2);
                ctx.stroke();
                // Cristales de hielo
                for (let i = 0; i < 8; i++) {
                    const ang = (i / 8) * Math.PI * 2 + performance.now() / 400;
                    const r = 38 + Math.sin(performance.now() / 200 + i) * 5;
                    ctx.beginPath();
                    ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
                    ctx.lineTo(Math.cos(ang) * (r + 12), Math.sin(ang) * (r + 12));
                    ctx.stroke();
                }
                ctx.globalAlpha = 1;
            }

            ctx.restore(); // fin scale

            // Indicador de fase 2 (brillo rojo alrededor)
            if (e.phase === 2) {
                ctx.globalAlpha = 0.3 + Math.sin(performance.now() / 200) * 0.2;
                ctx.strokeStyle = '#e0483e';
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.ellipse(0, 0, 55 * scale, 30 * scale, 0, 0, Math.PI * 2);
                ctx.stroke();
                ctx.globalAlpha = 1;
            }

            ctx.restore();
        }

        function drawWorms() {
            for (const w of worms) {
                const pts = wormSegPositions(w);
                ctx.save();
                ctx.strokeStyle = '#2b1b12';
                ctx.lineWidth = w.segR * 1.5 + 3;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                ctx.beginPath();
                ctx.moveTo(pts[0].x, pts[0].y);
                for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
                ctx.stroke();
                ctx.strokeStyle = '#5a3a1e';
                ctx.lineWidth = w.segR * 1.5;
                ctx.beginPath();
                ctx.moveTo(pts[0].x, pts[0].y);
                for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
                ctx.stroke();
                for (let i = 0; i < pts.length; i++) {
                    const p = pts[i];
                    const isHead = i === 0;
                    ctx.fillStyle = i % 2 === 0 ? '#6b4423' : '#7a5230';
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, isHead ? w.segR + 2 : w.segR - 2, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.strokeStyle = '#2b1b12';
                    ctx.lineWidth = 1.6;
                    ctx.stroke();
                    ctx.strokeStyle = '#3a2413';
                    ctx.lineWidth = 1.6;
                    ctx.beginPath();
                    ctx.moveTo(p.x - 6, p.y + 6);
                    ctx.lineTo(p.x - 10, p.y + 11);
                    ctx.stroke();
                    ctx.beginPath();
                    ctx.moveTo(p.x + 6, p.y + 6);
                    ctx.lineTo(p.x + 10, p.y + 11);
                    ctx.stroke();
                    if (isHead) {
                        ctx.fillStyle = '#fff';
                        ctx.beginPath();
                        ctx.arc(p.x - 4, p.y - 3, 3, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.beginPath();
                        ctx.arc(p.x + 4, p.y - 3, 3, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.fillStyle = '#2b1b12';
                        ctx.beginPath();
                        ctx.arc(p.x - 4, p.y - 3, 1.4, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.beginPath();
                        ctx.arc(p.x + 4, p.y - 3, 1.4, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.strokeStyle = '#2b1b12';
                        ctx.lineWidth = 2;
                        ctx.lineCap = 'round';
                        ctx.beginPath();
                        ctx.moveTo(p.x - 2, p.y - 9);
                        ctx.quadraticCurveTo(p.x - 8, p.y - 13, p.x - 9, p.y - 17);
                        ctx.stroke();
                        ctx.beginPath();
                        ctx.moveTo(p.x + 2, p.y - 9);
                        ctx.quadraticCurveTo(p.x + 8, p.y - 13, p.x + 9, p.y - 17);
                        ctx.stroke();
                    }
                }
                ctx.restore();
            }
        }

        function drawEnemies() {
            for (const e of enemies) {
                if (e.kind === 'fly') drawFly(e);
                else if (e.kind === 'boss') drawBoss(e);
            }
        }

        function drawBullets() {
            ctx.font = '20px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            // Dibujar estelas primero (detrás de las balas)
            for (const b of bullets) {
                if (b.pierce || b.mega) {
                    ctx.save();
                    ctx.globalAlpha = 0.4;
                    ctx.strokeStyle = b.mega ? '#8b5a2b' : '#5da8ff';
                    ctx.lineWidth = b.mega ? 8 : 3;
                    ctx.lineCap = 'round';
                    ctx.beginPath();
                    ctx.moveTo(b.x, b.y);
                    ctx.lineTo(b.x - b.vx * 0.15, b.y - b.vy * 0.15);
                    ctx.stroke();
                    ctx.restore();
                }
            }
            for (const b of bullets) {
                ctx.save();
                ctx.translate(b.x, b.y);
                ctx.rotate(Math.sin(b.rot) * 0.3);
                if (b.mega) {
                    ctx.shadowColor = '#8b5a2b';
                    ctx.shadowBlur = 28;
                    ctx.font = '56px sans-serif';
                    ctx.fillText('💩', 0, 0);
                } else if (b.pierce) {
                    ctx.shadowColor = '#5da8ff';
                    ctx.shadowBlur = 10;
                    ctx.font = b.spicy ? '22px sans-serif' : '18px sans-serif';
                    ctx.fillText('💩', 0, 0);
                } else {
                    ctx.font = b.spicy ? '22px sans-serif' : '18px sans-serif';
                    ctx.fillText('💩', 0, 0);
                    if (b.spicy) {
                        ctx.font = '11px sans-serif';
                        ctx.fillText('🌶️', 10, -10);
                    }
                }
                ctx.restore();
            }
            for (const b of enemyBullets) {
                if (b.tongue) {
                    // Lengua de la iguana - línea larga y ondulada
                    ctx.save();
                    ctx.translate(b.x, b.y);
                    const ang = Math.atan2(b.vy, b.vx);
                    ctx.rotate(ang);
                    ctx.strokeStyle = '#e0483e';
                    ctx.lineWidth = 6;
                    ctx.lineCap = 'round';
                    ctx.shadowColor = '#e0483e';
                    ctx.shadowBlur = 10;
                    ctx.beginPath();
                    ctx.moveTo(0, 0);
                    for (let i = 1; i <= 4; i++) {
                        const segLen = 8;
                        const wave = Math.sin(performance.now() / 100 + i) * 4;
                        ctx.lineTo(i * segLen, wave);
                    }
                    ctx.stroke();
                    // Punta de la lengua
                    ctx.fillStyle = '#ff6b5a';
                    ctx.beginPath();
                    ctx.ellipse(32, Math.sin(performance.now() / 100 + 4) * 4, 8, 5, 0, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                } else if (b.bubble) {
                    // Burbuja de las sardinas - visible y sólida como otros proyectiles
                    ctx.save();
                    ctx.translate(b.x, b.y);
                    // Burbuja exterior sólida
                    const grad = ctx.createRadialGradient(-3, -3, 0, 0, 0, b.r);
                    grad.addColorStop(0, '#ffffff');
                    grad.addColorStop(0.4, '#88ccff');
                    grad.addColorStop(1, '#4488ff');
                    ctx.fillStyle = grad;
                    ctx.beginPath();
                    ctx.arc(0, 0, b.r, 0, Math.PI * 2);
                    ctx.fill();
                    // Borde visible
                    ctx.strokeStyle = '#2266aa';
                    ctx.lineWidth = 2;
                    ctx.stroke();
                    // Reflejo simple
                    ctx.fillStyle = 'rgba(255,255,255,0.8)';
                    ctx.beginPath();
                    ctx.arc(-b.r * 0.3, -b.r * 0.3, b.r * 0.25, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                } else {
                    ctx.fillStyle = b.web ? '#c9b79c' : '#5a3a1e';
                    ctx.beginPath();
                    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.strokeStyle = '#2b1b12';
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                    if (b.web) {
                        ctx.strokeStyle = '#efe3c4';
                        ctx.lineWidth = 1;
                        ctx.beginPath();
                        ctx.moveTo(b.x - 5, b.y);
                        ctx.lineTo(b.x + 5, b.y);
                        ctx.moveTo(b.x, b.y - 5);
                        ctx.lineTo(b.x, b.y + 5);
                        ctx.stroke();
                    }
                }
            }
            ctx.textAlign = 'left';
            ctx.textBaseline = 'alphabetic';
        }

        const POWERUP_ICONS = { triple: '3️⃣', spicy: '🌶️', shield: '🍃', laser: '⚡', slow: '🐌', magnet: '🧲', freeze: '❄️', nuke: '☢️', heart: '❤️' };

        function drawPowerUps() {
            ctx.font = '24px sans-serif';
            ctx.textAlign = 'center';
            for (const p of powerUps) {
                ctx.save();
                ctx.translate(p.x, p.y);
                ctx.fillStyle = 'rgba(255,255,255,0.85)';
                ctx.beginPath();
                ctx.arc(0, 0, 16, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = '#2b1b12';
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.font = '18px sans-serif';
                ctx.fillText(POWERUP_ICONS[p.type] || '❓', 0, 7);
                ctx.restore();
            }
            ctx.textAlign = 'left';
        }

        function drawParticles() {
            for (const p of particles) {
                ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
                ctx.fillStyle = p.color;
                ctx.beginPath();
                ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
        }

        function drawPopups() {
            ctx.textAlign = 'center';
            for (const p of popups) {
                ctx.globalAlpha = Math.max(0, p.life / 0.8);
                ctx.font = 'bold 14px Trebuchet MS';
                ctx.strokeStyle = '#2b1b12';
                ctx.lineWidth = 3;
                ctx.strokeText(p.text, p.x, p.y);
                ctx.fillStyle = p.color;
                ctx.fillText(p.text, p.x, p.y);
            }
            ctx.globalAlpha = 1;
            ctx.textAlign = 'left';
        }

        /* ============================ FLOW ============================ */
        function showMenu() {
            state = 'menu';
            const highScore = getHighScore();
            announceToScreenReader('Menú principal. CAGALA, una parodia de Galaga. Puntuación máxima: ' + highScore + '.');
            ovContent.innerHTML = `
    <div class="bigpoop">💩</div>
    <h1>CAGALA</h1>
    <div class="sub">UNA PARODIA DE GALAGA</div>
    ${highScore > 0 ? `<div id="highScoreDisplay" class="highscore-display">🏆 MÁXIMA: ${String(highScore).padStart(6,'0')}</div>` : ''}
    <p class="desc">Eres una hormiguita en el picnic. Dispara caca con la boca y defiende el mantel de las moscas invasoras, la oruga gigante y sus cinco jefes: el Escarabajo Gigante, la Avispa Reina, la Araña, la Iguana Monumental y el Banco de Sardinas. Junta puntos para ganar vidas extra y encadena bajas para subir tu combo.</p>
    <button class="playbtn" id="startBtn" autofocus>JUGAR</button>
    <div id="controlsHint">${isTouch? 'Usa los botones para moverte y disparar' : 'Flechas / A-D para moverte · ESPACIO para disparar · E para poder especial'}</div>
  `;
  overlay.classList.remove('hidden');
  const startBtn = document.getElementById('startBtn');
  startBtn.addEventListener('click', ()=>{ requestGameFullscreen(); resetGame(); state='playing'; overlay.classList.add('hidden'); startMusic(); showPauseBtn(); showFsBtn(); announceToScreenReader('Partida iniciada. Mundo 1, oleada 1.'); });
  startBtn.focus();
}

function endGame(){
  pauseAllMusic(); // detiene la música normal y la del jefe
  pauseBtnEl.classList.add('hidden');
  hideFsBtn();
  const highScore = getHighScore();
  const isNewHighScore = score > highScore;
  if (isNewHighScore) { setHighScore(score); stats.highScore = score; }
  if (world > stats.maxWorld) { stats.maxWorld = world; }
  saveStats(stats);
  announceToScreenReader(`Fin del juego. Puntaje final: ${score}. ${isNewHighScore ? '¡Nueva puntuación máxima!' : 'Puntuación máxima: ' + highScore}. Mundo ${world}-${isBossWave?'B':wave}.`);
  setTimeout(()=>{
    state='gameover';
    ovContent.innerHTML = `
      <div class="bigpoop">💀💩</div>
      <h1 class="ov-title-sm">FIN DEL JUEGO</h1>
      <div id="scoreLine">PUNTAJE: ${String(score).padStart(6,'0')} &nbsp;·&nbsp; MUNDO ${world}-${isBossWave?'B':wave}</div>
      ${isNewHighScore ? '<div class="new-highscore">🏆 ¡NUEVA MÁXIMA!</div>' : `<div class="highscore-line">Máxima: ${String(highScore).padStart(6,'0')}</div>`}
      <button class="playbtn" id="retryBtn" autofocus>JUGAR DE NUEVO</button>
    `;
    overlay.classList.remove('hidden');
    const retryBtn = document.getElementById('retryBtn');
    retryBtn.addEventListener('click', ()=>{ requestGameFullscreen(); resetGame(); state='playing'; overlay.classList.add('hidden'); startMusic(); showPauseBtn(); showFsBtn(); announceToScreenReader('Nueva partida iniciada. Mundo 1, oleada 1.'); });
    retryBtn.focus();
  }, 900);
}

function handleStartInput(){
  const btn = document.getElementById('startBtn') || document.getElementById('retryBtn');
  if(btn) btn.click();
}

showMenu();
requestAnimationFrame(loop);

})();