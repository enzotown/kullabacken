/* Röst från Shipholm: färdiga MP3-filer i /ljud, med webbläsarens röst som reserv.
 *
 * ljud/lines.js fyller window.__ROST = { "exakt mening": "filnamn" }.
 *
 *   window.__rost(text)       -> true om en fil spelades (eller försökte spelas)
 *   window.__rost(text, true) -> samma (nu finns kvar för gamla anrop)
 *   window.__rostFler([a, b]) -> flera klipp som en mening, efter varandra
 *   window.__rostStopp()      -> stoppar pågående fil och tömmer kön (bara vid barnets tryck)
 *   window.__rostTalar()      -> true medan en mening spelas eller väntar i kön
 *   window.__rostFinns(text)  -> true om texten har en fil
 *   window.__rostUpplast      -> true när ljudet är upplåst av ett första tryck
 *   window.__rostFel(text)    -> anropas om webbläsaren nekade uppspelningen
 *
 * Viktigt (iPad/iPhone): Safari startar bara ljud inifrån ett tryck. Därför
 *  - skapas varje ljud bara en gång och återanvänds (pool),
 *  - låses alla röster upp med ett tystlit tryck på sidan första gången,
 *  - säger appen sin mening direkt i klickhanteraren (se app.js).
 *
 * Kö: ingen mening klipps någonsin av. Sägs något nytt medan en mening spelas
 * väntar det tills den är slut. Ett tryck medan en mening spelas väntar som
 * nästa mening (och ersätter det som väntade); utan tryck läggs meningen sist.
 * Högst 2 meningar väntar (den äldsta som väntar släpps), och samma mening
 * köas aldrig två gånger i rad. Klippen i en __rostFler-kedja är en mening
 * och spelas alltid hela. __rostStopp() (barnet lämnar en skärm, en stoppknapp)
 * stoppar och tömmer kön.
 *
 * Upplåsningen vid första trycket spelar varje fil ljudlöst (muted – iPad och
 * iPhone bryr sig inte om volume) och rör aldrig en fil som ska höras.
 */
(function () {
  var ROST = (window.__ROST = window.__ROST || {});
  var pool = {};
  var inne = null;
  var inneText = null;   /* texten som spelas just nu */
  var serie = 0;
  var misslyckad = null;   /* mening som nekades före första trycket */
  var dbg = [];
  function log(s) { dbg.push(s); if (dbg.length > 40) dbg.shift(); }   /* varje ny uppspelning får ett nummer, så gamla löften inte stör */

  window.__rostUpplast = false;

  function element(id) {
    var a = pool[id];
    if (!a) {
      try {
        a = new Audio('ljud/' + id + '.mp3');
        a.preload = 'auto';
        a.setAttribute('playsinline', '');
        a.setAttribute('data-fil', id + '.mp3');
        a.load();
      } catch (e) { return null; }
      a.addEventListener('ended', function () { if (inne === a) nasta(); });
      pool[id] = a;
    }
    return a;
  }

  function stopp() {
    if (inne) {
      try { inne.pause(); } catch (e) {}
      try { inne.currentTime = 0; } catch (e) {}
      inne = null;
    }
    inneText = null;
  }
  window.__rostStopp = function () { ko = []; kedja = []; serie++; stopp(); };   /* serie++: inget nytt försök efter stopp */

  /* ---- kön ---- */
  /* ko: meningar som väntar, var och en en lista med klipp (oftast ett).
     kedja: resten av klippen i meningen som spelas nu. */
  var ko = [], kedja = [], koVakt = null, tryckNu = null, forsoker = false;
  var KO_MAX = 2;
  /* sägs meningen inifrån ett tryck (eller en tangent) just nu? då: det trycket */
  function franTryck() {
    var e = window.event;
    return e && e.isTrusted && /^(pointer|mouse|touch|key|click|dblclick)/.test(e.type) ? e : null;
  }
  function spelar() { return !!(inne && (forsoker || (!inne.paused && !inne.ended))); }
  function upptagen() { return spelar() || kedja.length > 0; }
  window.__rostTalar = function () { return upptagen() || ko.length > 0; };
  /* ska filen höras nu eller snart? då får upplåsningen inte röra den */
  function behovs(a) {
    if (a === inne) return true;
    var alla = kedja.concat.apply(kedja, ko);
    for (var i = 0; i < alla.length; i++) if (pool[kolla(alla[i])] === a) return true;
    return false;
  }
  function nasta() {
    if (spelar()) return;
    if (kedja.length) { starta(kedja.shift()); return; }
    if (!ko.length) return;
    var m = ko.shift();
    kedja = m.slice(1);
    starta(m[0]);
  }
  /* reserv om 'ended' aldrig kommer (nekad, fel, avbruten) */
  function vakta() {
    if (koVakt) return;
    koVakt = setInterval(function () {
      if (!ko.length && !kedja.length) { clearInterval(koVakt); koVakt = null; return; }
      nasta();
    }, 400);
  }
  function kolla(text) { return ROST[String(text).trim()]; }
  window.__rostFinns = function (text) { return !!(text && ROST[String(text).trim()]); };

  /* play() kan avbrytas av att en annan röst pausas i samma andetag
     (AbortError). Då försöker vi igen ett par gånger i stället för att bli tysta. */
  function spela(a, text, forsok, min) {
    var p = a.play();
    if (!p || !p.catch) return;
    p.catch(function (e) {
      log('fel ' + (e && e.name) + ' min=' + min + ' serie=' + serie + ' pausad=' + a.paused + ' tid=' + a.currentTime.toFixed(2));
      if (min !== serie) return;   /* ett äldre play() som avbröts – strunt i det */
      if (e && e.name === 'AbortError' && forsok < 3) {
        forsoker = true;
        setTimeout(function () { forsoker = false; if (min === serie) spela(a, text, forsok + 1, min); }, 90);
        return;
      }
      if (inne === a) inne = null;
      nasta();
      if (e && (e.name === 'NotAllowedError' || e.name === 'NotSupportedError')) misslyckad = text;
      log('nekad: ' + text.slice(0, 24));
      if (window.__rostFel) window.__rostFel(text, e);
    });
  }

  function nyckel(m) { return m.join(' | '); }
  /* det som hörs sist innan en ny mening skulle börja */
  function sista() {
    if (ko.length) return nyckel(ko[ko.length - 1]);
    return inneText === null ? null : nyckel([inneText].concat(kedja));
  }
  /* m: en mening som en lista med klipp */
  function saga(m) {
    var e = franTryck();
    if (e && e !== tryckNu) {
      tryckNu = e;
      /* barnets tryck: inget spelas -> direkt (Safari kräver det inifrån trycket) */
      if (!upptagen()) { ko = []; kedja = m.slice(1); return starta(m[0]); }
      /* något spelas: låt det tala klart, det senaste trycket väntar näst på tur */
      ko = (nyckel(m) === nyckel([inneText].concat(kedja))) ? [] : [m];
      vakta();
      return true;
    }
    if (upptagen() || ko.length) {
      if (sista() !== nyckel(m)) { ko.push(m); if (ko.length > KO_MAX) ko.shift(); }
      vakta();
      return true;
    }
    kedja = m.slice(1);
    return starta(m[0]);
  }

  window.__rost = function (text, nu) {
    if (!text || !kolla(text)) return false;
    return saga([String(text)]);
  };

  function starta(text) {
    var id = kolla(text);
    var a = id && element(id);
    if (!a) return false;
    /* En röst i taget – men pausa inte den fil vi just ska spela om:
       pause() + play() i samma andetag ger AbortError i Safari. */
    log('spela ' + id + ' serie=' + (serie + 1) + ' inne=' + (inne ? (inne.getAttribute('data-fil') || '?') : 'null') + ' pausad=' + (inne ? inne.paused : '-'));
    if (inne && inne !== a) stopp();
    inne = a;
    inneText = String(text);
    try { a.currentTime = 0; } catch (e) {}
    a.muted = false;
    a.volume = 1;
    spela(a, String(text), 1, ++serie);
    return true;
  };

  /* Flera meningar i rad (t.ex. två halvor av samma besked): spelas efter varandra.
     Returnerar false om någon mening saknar fil, så appen är tyst i stället. */
  window.__rostFler = function (texter) {
    if (!texter || !texter.length) return false;
    for (var i = 0; i < texter.length; i++) {
      if (!kolla(texter[i])) return false;
    }
    return saga(texter.map(String));
  };

  /* Lås upp ljudet vid första trycket: spela varje röst tyst en kort stund.
     Efter det får sidan spela även från timers (t.ex. nästa mening i sagan). */
  var last = false;
  function lasUpp() {
    if (last) return;
    last = true;
    var kvar = misslyckad;
    misslyckad = null;
    if (kvar && !window.__rostPending) setTimeout(function () { window.__rost(kvar); }, 160);
    window.__rostUpplast = true;
    for (var k in ROST) {
      if (!Object.prototype.hasOwnProperty.call(ROST, k)) continue;
      (function (a) {
        if (!a || behovs(a)) return;   /* den här ska höras – lås inte upp den med en paus */
        a.muted = true;
        a.volume = 0;
        var tillbaka = function () { a.muted = false; a.volume = 1; };
        var p = a.play();
        if (p && p.then) {
          p.then(function () {
            setTimeout(function () {
              /* rösten spelar den nu – pausa inte. En fil som bara väntar i kön
                 stoppas tyst här och spelas från början när det blir dess tur
                 (annars hördes den ovanpå meningen före). */
              if (a === inne) { tillbaka(); return; }
              try { a.pause(); a.currentTime = 0; } catch (e) {}
              tillbaka();
            }, 120);
          }).catch(tillbaka);
        } else {
          tillbaka();
        }
      })(element(ROST[k]));
    }
    if (window.__rostPending) window.__rostPending();
  }
  /* testkrok: vad spelas just nu? */
  window.__rostStatus = function () {
    return {
      upplast: !!window.__rostUpplast,
      filer: Object.keys(pool).length,
      dbg: dbg.slice(-12),
      spelar: inne ? { fil: inne.getAttribute('data-fil') || inne.src.split('/').pop(), tid: Math.round((inne.currentTime || 0) * 10) / 10, pausad: !!inne.paused, fel: inne.error ? inne.error.code : 0 } : null
    };
  };

  window.addEventListener('pointerdown', lasUpp, { once: true });
  window.addEventListener('touchstart', lasUpp, { once: true, passive: true });
})();