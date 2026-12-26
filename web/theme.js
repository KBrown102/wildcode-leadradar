/* WildCode 获客雷达 · 主题运行时
 * 主题表从 wildcode-wallpaper 的 src/shared/theme.ts 原样移植：五套配色 + 各自一张背景素材。
 * 只负责把主题落到 :root 变量和背景层上；所有组件样式读变量，换主题不重渲染。
 * 存两处：localStorage（首屏秒开、防闪）+ data/settings.json 的 appearance 字段（跨浏览器/清缓存不丢）。
 */
(function () {
  'use strict';

  var THEMES = [
    { id: 'rock', label: '岩灰', base: '#121316', panel: '#17181C', accent: '#8A95A6', backdrop: 'rock.jpg', backdropDim: 32 },
    { id: 'sea', label: '暮海', base: '#0D1219', panel: '#121821', accent: '#6F93CD', backdrop: 'sea.jpg', backdropDim: 32 },
    { id: 'pine', label: '松风', base: '#0E1413', panel: '#131A18', accent: '#68A089', backdrop: 'pine.jpg', backdropDim: 34 },
    { id: 'sand', label: '砂野', base: '#141110', panel: '#1A1614', accent: '#BD875E', backdrop: 'sand.jpg', backdropDim: 36 },
    { id: 'paper', label: '墨笺', base: '#161513', panel: '#1B1A17', accent: '#A9997A', backdrop: 'paper.jpg', backdropDim: 40 },
  ];
  var DEFAULT_THEME = 'rock';
  var LEGACY_IDS = { graphite: 'rock', deep: 'sea', pine: 'pine', clay: 'sand', paper: 'paper' };
  var LS_KEY = 'lr.appearance';
  // uiMode：std 工作台模式 / hud 指挥舱模式（同一套配色与主题，只换界面密度与装饰层）
  var UI_MODES = [{ id: 'std', label: '工作台模式' }, { id: 'hud', label: 'HUD 模式' }];
  function normalizeUiMode(v) { return v === 'hud' ? 'hud' : 'std'; }
  var state = { themeId: DEFAULT_THEME, accent: '', uiMode: 'std' };

  function isValidHex(color) { return /^#[0-9a-fA-F]{6}$/.test(String(color || '')); }
  function normalizeThemeId(themeId) {
    var mapped = LEGACY_IDS[themeId] || themeId;
    return THEMES.some(function (t) { return t.id === mapped; }) ? mapped : DEFAULT_THEME;
  }
  function findTheme(themeId) {
    var id = normalizeThemeId(themeId);
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i];
    return THEMES[0];
  }
  function resolveAccent(themeId, accent) {
    if (accent && isValidHex(accent)) return accent;
    return findTheme(themeId).accent;
  }
  function hexToRgb(hex) {
    var v = hex.replace('#', '');
    if (v.length === 3) v = v.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(v, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  // 往白色混，得到同色系浅色，用于强调文字（同 wallpaper 的 lighten）
  function lighten(hex, amount) {
    if (amount === undefined) amount = 0.34;
    var c = hexToRgb(hex);
    var mix = function (x) { return Math.round(x + (255 - x) * amount); };
    return 'rgb(' + mix(c[0]) + ', ' + mix(c[1]) + ', ' + mix(c[2]) + ')';
  }
  // 强调色上的字：中等亮度的青绿/砂金配白字对比不够
  function onAccentText(hex) {
    if (!isValidHex(hex)) return '#F4F5F6';
    var c = hexToRgb(hex);
    return (c[0] * 299 + c[1] * 587 + c[2] * 114) / 1000 > 140 ? '#101114' : '#F4F5F6';
  }

  function apply(themeId, accent, uiMode) {
    var spec = findTheme(themeId);
    var brand = (accent && isValidHex(accent)) ? accent : spec.accent;
    var mode = uiMode === undefined ? state.uiMode : normalizeUiMode(uiMode);
    var root = document.documentElement;
    root.dataset.theme = spec.id;
    root.dataset.ui = mode;
    root.style.setProperty('--color-bg-base', spec.base);
    root.style.setProperty('--color-bg-panel', spec.panel);
    root.style.setProperty('--color-brand', brand);
    root.style.setProperty('--color-brand-light', lighten(brand, 0.34));
    root.style.setProperty('--accent-rgb', hexToRgb(brand).join(', '));
    root.style.setProperty('--color-on-brand', onAccentText(brand));
    state = { themeId: spec.id, accent: (accent && isValidHex(accent)) ? accent : '', uiMode: mode };

    var photo = document.getElementById('bgPhoto');
    var scrim = document.getElementById('bgScrim');
    if (photo) photo.style.backgroundImage = spec.backdrop ? 'url("/themes/' + spec.backdrop + '")' : 'none';
    if (scrim) scrim.style.opacity = String((spec.backdropDim || 32) / 100);
    var shell = document.getElementById('shell');
    if (shell) shell.classList.toggle('has-bg', !!spec.backdrop);
    return spec;
  }

  // 写 localStorage（首屏防闪用）；写服务端由界面里的「保存外观」负责
  function persistLocal(themeId, accent, uiMode) {
    try { localStorage.setItem(LS_KEY, JSON.stringify({ theme: themeId, accent: accent || '', uiMode: normalizeUiMode(uiMode) })); } catch (e) {}
  }

  function set(themeId, accent, uiMode) {
    var spec = apply(themeId, accent, uiMode);
    persistLocal(spec.id, state.accent, state.uiMode);
    return spec;
  }

  function loadLocal() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return null;
      var o = JSON.parse(raw);
      return { theme: normalizeThemeId(o.theme), accent: isValidHex(o.accent) ? o.accent : '', uiMode: normalizeUiMode(o.uiMode) };
    } catch (e) { return null; }
  }

  function current() { return { themeId: state.themeId, accent: state.accent, uiMode: state.uiMode, theme: findTheme(state.themeId) }; }

  // 启动时立刻套一次本地缓存；此时 body 还没解析完，背景层等 boot 时再 apply 一次补上
  var initial = loadLocal();
  apply(initial ? initial.theme : DEFAULT_THEME, initial ? initial.accent : '', initial ? initial.uiMode : 'std');

  window.LRTheme = {
    THEMES: THEMES,
    UI_MODES: UI_MODES,
    DEFAULT_THEME: DEFAULT_THEME,
    LS_KEY: LS_KEY,
    isValidHex: isValidHex,
    normalizeThemeId: normalizeThemeId,
    normalizeUiMode: normalizeUiMode,
    findTheme: findTheme,
    resolveAccent: resolveAccent,
    onAccentText: onAccentText,
    apply: apply,
    set: set,
    loadLocal: loadLocal,
    current: current,
  };
})();