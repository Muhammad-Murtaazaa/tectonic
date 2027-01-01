/* @ds-bundle: {"format":4,"namespace":"Tectonic","components":[{"name":"Icon"},{"name":"Button"},{"name":"IconButton"},{"name":"Chip"},{"name":"SearchField"},{"name":"Checkbox"},{"name":"QuantityStepper"},{"name":"Avatar"},{"name":"AvatarStack"},{"name":"StatusPill"},{"name":"HeatMeter"},{"name":"Stat"},{"name":"DataTable"},{"name":"Totals"},{"name":"LeadCard"},{"name":"TaskCard"},{"name":"ProductTile"},{"name":"CartLine"},{"name":"TopBar"},{"name":"SideRail"},{"name":"PageHeader"},{"name":"SectionHeader"},{"name":"Panel"},{"name":"ActionBar"},{"name":"AgentComposer"},{"name":"AgentMessage"},{"name":"ModuleCard"},{"name":"TextField"},{"name":"Select"},{"name":"Switch"},{"name":"Tabs"},{"name":"Alert"},{"name":"RecordHeader"},{"name":"StageTracker"},{"name":"BoardColumn"},{"name":"WorkItemCard"},{"name":"ActivityFeed"},{"name":"ModuleGrid"},{"name":"LineChart"},{"name":"BarChart"},{"name":"Sparkline"},{"name":"ProgressBar"},{"name":"BreakdownBar"},{"name":"KpiCard"}]} */
(function () {
  'use strict';
  var React = window.React;
  var h = React.createElement;
  var useState = React.useState;

  function cx() {
    var out = [];
    for (var i = 0; i < arguments.length; i++) if (arguments[i]) out.push(arguments[i]);
    return out.join(' ');
  }
  function omit(obj, keys) {
    var o = {};
    for (var k in obj) if (Object.prototype.hasOwnProperty.call(obj, k) && keys.indexOf(k) < 0) o[k] = obj[k];
    return o;
  }
  // A value that is controlled when `value` is given, else held locally.
  function useControllable(value, initial, onChange) {
    var st = useState(initial);
    var controlled = value !== undefined;
    return [controlled ? value : st[0], function (v) { if (!controlled) st[1](v); if (onChange) onChange(v); }];
  }

  /* ---------- Icon ---------- */
  var ICONS = {
    'arrow-up-right': 'M7 17L17 7M8.5 7H17v8.5',
    'arrow-left': 'M19 12H5M11 18l-6-6 6-6',
    'chevron-left': 'M15 6l-6 6 6 6',
    'chevron-right': 'M9 6l6 6-6 6',
    'chevron-down': 'M6 9l6 6 6-6',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    x: 'M6 6l12 12M18 6L6 18',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    search: 'M11 4a7 7 0 1 1 0 14a7 7 0 0 1 0-14zM20 20l-4.2-4.2',
    sliders: 'M6 4v16M12 4v16M18 4v16M4 8h4M10 15h4M16 10h4',
    calendar: 'M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM4 10h16M8 3v4M16 3v4',
    bell: 'M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0',
    mail: 'M3.5 6.5h17v11h-17zM4 7l8 6 8-6',
    phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z',
    file: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
    home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
    chat: 'M4 5h16v11H9l-5 4z',
    folder: 'M3.5 6.5h6l2 2h9v10h-17z',
    grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    cart: 'M3 4h2.5l2.2 11h10.6L20 7H6.5M9 19.5h.01M17 19.5h.01',
    box: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
    users: 'M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7zM3 20a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5a6 6 0 0 1 3 5.5',
    user: 'M12 12a4 4 0 1 0 0-8a4 4 0 0 0 0 8zM5 20a7 7 0 0 1 14 0',
    chart: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3',
    settings: 'M12 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6zM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1',
    scan: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M8 8h3v3H8zM13 13h3v3h-3zM13 8h3M8 13v3',
    more: { d: 'M5 12h.01M12 12h.01M19 12h.01', w: 3 },
    printer: 'M7 9V4h10v5M6 17H4v-8h16v8h-2M7 14h10v6H7z',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
    download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
    edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
    video: 'M3.5 7h11v10h-11zM14.5 10.5l6-3.5v10l-6-3.5',
    send: 'M12 19V5M6 11l6-6 6 6',
    paperclip: 'M20 11.5l-8.2 8.2a5 5 0 0 1-7-7L13 4.5a3.3 3.3 0 0 1 4.7 4.7l-8.2 8.2a1.7 1.7 0 0 1-2.4-2.4L14.5 7.5',
    mic: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zM6 11a6 6 0 0 0 12 0M12 17v4',
    layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
    workflow: 'M4 5h6v5H4zM14 14h6v5h-6zM7 10v3.5A1.5 1.5 0 0 0 8.5 15H14',
    card: 'M3.5 6h17v12h-17zM3.5 10h17M7 14.5h4',
    spark: { d: 'M12 3c.6 4.8 2.2 6.4 7 7-4.8.6-6.4 2.2-7 7-.6-4.8-2.2-6.4-7-7 4.8-.6 6.4-2.2 7-7zM19 15.5c.3 2 .9 2.6 2.5 2.9-1.6.3-2.2.9-2.5 2.6-.3-1.7-.9-2.3-2.5-2.6 1.6-.3 2.2-.9 2.5-2.9z', fill: true },
    loader: 'M12 3a9 9 0 1 0 9 9',
    alert: 'M12 4l9 16H3zM12 10v4.5M12 17.5h.01',
    info: 'M12 3a9 9 0 1 1 0 18a9 9 0 0 1 0-18zM12 11v5.5M12 7.5h.01',
    'check-circle': 'M12 3a9 9 0 1 1 0 18a9 9 0 0 1 0-18zM8 12.5l2.8 2.8L16.5 9.5',
    clock: 'M12 3a9 9 0 1 1 0 18a9 9 0 0 1 0-18zM12 7v5l3 2',
    'trend-up': 'M4 17l6-6 4 4 6-7M14 8h6v6',
    'trend-down': 'M4 7l6 6 4-4 6 7M14 16h6v-6',
    factory: 'M3 20V10l5 3V10l5 3V6l3-2h3v16zM7 17h2M12 17h2M17 8v2',
    truck: 'M3 6h11v10H3zM14 10h4l3 3v3h-7M7 18.5h.01M17 18.5h.01',
    receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3',
    briefcase: 'M4 7h16v12H4zM9 7V4.5h6V7M4 12.5h16',
    wrench: 'M14.5 6.5a4 4 0 0 0 5 5L21 13l-8 8-2-2 1.5-1.5a4 4 0 0 1-5-5L3 8.5 5.5 6l4 4z',
    'clipboard-check': 'M8 4h8v3H8zM6 5.5H5v15h14v-15h-1M9 13.5l2 2 4-4',
    tag: 'M3.5 12.5V4h8.5l8.5 8.5-8.5 8.5zM8 8h.01',
    bag: 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2',
    building: 'M5 21V4h10v17M15 9h4v12M3 21h18M8.5 8h3M8.5 12h3M8.5 16h3',
    headset: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H4zM17 14h3v5h-3zM20 19c0 1.5-2 2-5 2',
    wallet: 'M4 6h14v3M4 6v13h16V9H4M16 14h.01',
    kanban: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v6h-4z',
    calculator: 'M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01',
    globe: 'M12 3a9 9 0 1 1 0 18a9 9 0 0 1 0-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18'
  };

  function Icon(props) {
    var def = ICONS[props.name];
    if (!def) return null;
    var size = props.size || 20;
    var d = typeof def === 'string' ? def : def.d;
    var fill = typeof def === 'object' && def.fill;
    var sw = typeof def === 'object' && def.w ? def.w : (props.strokeWidth || 1.5);
    var rest = omit(props, ['name', 'size', 'strokeWidth', 'className', 'title']);
    return h('svg', Object.assign({
      width: size, height: size, viewBox: '0 0 24 24',
      fill: fill ? 'currentColor' : 'none', stroke: fill ? 'none' : 'currentColor',
      strokeWidth: sw, strokeLinecap: 'round', strokeLinejoin: 'round',
      className: cx('tt-icon', props.className),
      'aria-hidden': props.title ? undefined : true, role: props.title ? 'img' : undefined, focusable: 'false'
    }, rest), props.title ? h('title', null, props.title) : null, h('path', { d: d }));
  }
  Icon.names = Object.keys(ICONS);

  /* ---------- Actions ---------- */
  function Button(props) {
    var variant = props.variant || 'inverse', size = props.size || 'md', shape = props.shape || 'pill';
    var rest = omit(props, ['variant', 'size', 'shape', 'icon', 'iconEnd', 'block', 'className', 'children']);
    var iconSize = size === 'lg' ? 20 : 16;
    return h('button', Object.assign({ type: 'button' }, rest, {
      className: cx('tt-btn', 'tt-btn--' + variant, 'tt-btn--' + size, 'tt-btn--' + shape, props.block && 'tt-btn--block', props.className)
    }),
      props.icon ? h('span', { className: 'tt-btn__icon' }, h(Icon, { name: props.icon, size: iconSize })) : null,
      props.children != null ? h('span', { className: 'tt-btn__label' }, props.children) : null,
      props.iconEnd ? h(Icon, { name: props.iconEnd, size: iconSize }) : null);
  }

  function IconButton(props) {
    var variant = props.variant || 'outline', size = props.size || 'md';
    var rest = omit(props, ['variant', 'size', 'icon', 'label', 'className', 'badge']);
    var px = size === 'sm' ? 16 : size === 'lg' ? 22 : 18;
    return h('button', Object.assign({ type: 'button', 'aria-label': props.label, title: props.label }, rest, {
      className: cx('tt-ibtn', 'tt-ibtn--' + variant, 'tt-ibtn--' + size, props.className)
    }), h(Icon, { name: props.icon, size: px }),
      props.badge != null ? h('span', { className: 'tt-ibtn__badge' }, props.badge) : null);
  }

  /* ---------- Inputs ---------- */
  function Chip(props) {
    var rest = omit(props, ['selected', 'count', 'icon', 'className', 'children']);
    return h('button', Object.assign({ type: 'button', 'aria-pressed': !!props.selected }, rest, {
      className: cx('tt-chip', props.selected && 'is-selected', props.className)
    }),
      props.icon ? h(Icon, { name: props.icon, size: 14 }) : null,
      h('span', null, props.children),
      props.count != null ? h('span', { className: 'tt-chip__count' }, props.count) : null);
  }

  function SearchField(props) {
    var rest = omit(props, ['onScan', 'className', 'label']);
    return h('label', { className: cx('tt-search', props.className) },
      h(Icon, { name: 'search', size: 18, className: 'tt-search__icon' }),
      h('input', Object.assign({ type: 'search', placeholder: 'Search product, SKU or barcode…', 'aria-label': props.label || props.placeholder || 'Search' }, rest)),
      props.onScan ? h(IconButton, { icon: 'scan', label: 'Scan barcode', variant: 'ghost', size: 'sm', onClick: props.onScan }) : null);
  }

  function Checkbox(props) {
    var rest = omit(props, ['label', 'className', 'hideLabel']);
    return h('label', { className: cx('tt-check', props.className) },
      h('input', Object.assign({ type: 'checkbox', 'aria-label': props.hideLabel ? props.label : undefined }, rest)),
      h('span', { className: 'tt-check__box', 'aria-hidden': true }, h(Icon, { name: 'check', size: 14, strokeWidth: 2.25 })),
      props.label && !props.hideLabel ? h('span', { className: 'tt-check__label' }, props.label) : null);
  }

  function QuantityStepper(props) {
    var min = props.min == null ? 0 : props.min, max = props.max == null ? 999 : props.max;
    var s = useControllable(props.value, props.defaultValue == null ? 1 : props.defaultValue, props.onChange);
    var v = s[0], set = s[1];
    var label = props.label || 'Quantity';
    return h('div', { className: cx('tt-stepper', props.className), role: 'group', 'aria-label': label },
      h('button', { type: 'button', 'aria-label': 'Decrease ' + label.toLowerCase(), disabled: v <= min, onClick: function () { set(Math.max(min, v - 1)); } }, h(Icon, { name: 'minus', size: 14 })),
      h('output', { 'aria-live': 'polite' }, v),
      h('button', { type: 'button', 'aria-label': 'Increase ' + label.toLowerCase(), disabled: v >= max, onClick: function () { set(Math.min(max, v + 1)); } }, h(Icon, { name: 'plus', size: 14 })));
  }

  /* ---------- Data display ---------- */
  function initials(name) {
    var p = String(name || '').trim().split(/\s+/);
    return ((p[0] || '')[0] || '').toUpperCase() + ((p.length > 1 ? p[p.length - 1][0] : '') || '').toUpperCase();
  }
  function Avatar(props) {
    var size = props.size || 36;
    var style = { width: size, height: size, fontSize: Math.round(size * 0.38) };
    return h('span', { className: cx('tt-avatar', props.tone && 'tt-avatar--' + props.tone, props.className), style: style, title: props.name },
      props.src ? h('img', { src: props.src, alt: props.name || '' }) : h('span', { 'aria-hidden': !!props.name }, initials(props.name)),
      !props.src && props.name ? h('span', { className: 'tt-sr' }, props.name) : null);
  }

  function AvatarStack(props) {
    var people = props.people || [], max = props.max || 3, size = props.size || 28;
    var shown = people.slice(0, max), extra = people.length - shown.length;
    return h('span', { className: cx('tt-stack', props.className) },
      shown.map(function (p, i) { return h(Avatar, { key: i, name: p.name || p, src: p.src, size: size, tone: p.tone }); }),
      extra > 0 ? h('span', { className: 'tt-avatar tt-stack__more', style: { width: size, height: size, fontSize: Math.round(size * 0.36) } }, '+' + extra) : null);
  }

  function StatusPill(props) {
    var tone = props.tone || 'neutral';
    return h('span', { className: cx('tt-pill', 'tt-pill--' + tone, props.className) },
      props.icon ? h(Icon, { name: props.icon, size: 12, strokeWidth: 2 }) : null, props.children);
  }

  function HeatMeter(props) {
    var level = Math.max(0, Math.min(5, props.level || 0));
    var colors = ['heat-2', 'heat-3', 'heat-4', 'heat-5', 'heat-5'];
    var dots = [];
    for (var i = 0; i < 5; i++) dots.push(h('i', { key: i, style: { background: 'var(--' + (i < level ? colors[i] : 'heat-1') + ')' } }));
    return h('span', { className: cx('tt-heat', props.className), role: 'img', 'aria-label': (props.label ? props.label + ': ' : 'Heat: ') + level + ' of 5' },
      props.label ? h('span', { className: 'tt-heat__label', 'aria-hidden': true }, props.label) : null,
      h('span', { className: 'tt-heat__dots', 'aria-hidden': true }, dots));
  }

  function Stat(props) {
    return h('div', { className: cx('tt-stat', props.className) },
      h('span', { className: 'metric tt-num' }, props.value),
      h('span', { className: 'tt-stat__side' },
        props.delta != null ? h('span', { className: 'tt-delta tt-delta--' + (props.tone || 'positive') }, props.delta) : h('span', { className: 'tt-delta tt-delta--empty' }),
        h('span', { className: 'tt-stat__label' }, props.label)));
  }

  function DataTable(props) {
    var cols = props.columns || [], rows = props.rows || [];
    var keyOf = function (r, i) { return props.rowKey ? r[props.rowKey] : i; };
    var sel = useControllable(props.selected, [], props.onSelect);
    var selected = sel[0], setSel = sel[1];
    var allOn = rows.length > 0 && selected.length === rows.length;
    function toggle(k) { setSel(selected.indexOf(k) >= 0 ? selected.filter(function (x) { return x !== k; }) : selected.concat([k])); }
    return h('div', { className: cx('tt-table', props.className) },
      h('div', { className: 'tt-table__scroll' },
        h('table', null,
          props.caption ? h('caption', { className: 'tt-sr' }, props.caption) : null,
          h('thead', null, h('tr', null,
            props.selectable ? h('th', { className: 'tt-table__check' }, h(Checkbox, { label: 'Select all rows', hideLabel: true, checked: allOn, onChange: function () { setSel(allOn ? [] : rows.map(keyOf)); } })) : null,
            cols.map(function (c) { return h('th', { key: c.key, style: { width: c.width, textAlign: c.align } }, c.header); }))),
          h('tbody', null, rows.map(function (r, i) {
            var k = keyOf(r, i), on = selected.indexOf(k) >= 0;
            return h('tr', { key: k, className: on ? 'is-selected' : undefined },
              props.selectable ? h('td', { className: 'tt-table__check' }, h(Checkbox, { label: 'Select row', hideLabel: true, checked: on, onChange: function () { toggle(k); } })) : null,
              cols.map(function (c) { return h('td', { key: c.key, style: { textAlign: c.align } }, c.render ? c.render(r) : r[c.key]); }));
          })))),
      props.footer || props.pages ? h('div', { className: 'tt-table__foot' },
        h('span', null, props.footer),
        props.pages ? h('span', { className: 'tt-pager' },
          h(IconButton, { icon: 'chevron-left', label: 'Previous page', variant: 'ghost', size: 'sm', disabled: (props.page || 1) <= 1, onClick: function () { props.onPage && props.onPage((props.page || 1) - 1); } }),
          h('span', { className: 'tt-pager__page' }, (props.page || 1) + ' / ' + props.pages),
          h(IconButton, { icon: 'chevron-right', label: 'Next page', variant: 'ghost', size: 'sm', disabled: (props.page || 1) >= props.pages, onClick: function () { props.onPage && props.onPage((props.page || 1) + 1); } })) : null) : null);
  }

  function Totals(props) {
    return h('dl', { className: cx('tt-totals', props.className) },
      (props.rows || []).map(function (r, i) { return h('div', { key: i, className: 'tt-totals__row' }, h('dt', null, r.label), h('dd', { className: 'tt-num' }, r.value)); }),
      props.total != null ? h('div', { className: 'tt-totals__row tt-totals__total' }, h('dt', null, props.totalLabel || 'Total'), h('dd', { className: 'tt-num' }, props.total)) : null);
  }

  /* ---------- Cards ---------- */
  function Notch(props) {
    return h('div', { className: 'tt-notch__btns' }, props.children);
  }

  function LeadCard(props) {
    return h('article', { className: cx('tt-card tt-card--outline tt-notch tt-lead', props.className) },
      h(Notch, null, h(IconButton, { icon: 'arrow-up-right', label: 'Open ' + props.name, size: 'sm', onClick: props.onOpen })),
      h(Avatar, { name: props.name, src: props.avatarSrc, size: 36 }),
      h('div', { className: 'tt-lead__who' },
        h('div', { className: 'body-strong' }, props.name),
        h('div', { className: 'tt-muted caption' }, props.role)),
      h('div', { className: 'tt-lead__foot' },
        h('div', null,
          h('div', { className: 'tt-subtle caption' }, 'Source'),
          h('div', { className: 'tt-tags' }, (props.sources || []).map(function (s) { return h('span', { key: s, className: 'tt-tag' }, s); }))),
        h(HeatMeter, { level: props.heat, label: props.heatLabel || 'Hot client' })));
  }

  function TaskCard(props) {
    var active = !!props.active, onBtn = active ? 'on-lime' : 'outline';
    // the notch buttons sit on the ground, outside the card's fill
    var a = props.assignee;
    return h('article', { className: cx('tt-card tt-notch tt-notch--2 tt-task', active && 'is-active', props.className) },
      h(Notch, null,
        h(IconButton, { icon: 'bell', label: 'Remind me', size: 'sm', onClick: props.onRemind }),
        h(IconButton, { icon: 'arrow-up-right', label: 'Open task', size: 'sm', onClick: props.onOpen })),
      props.person ? h('div', { className: 'tt-task__who' },
        h(Avatar, { name: props.person.name, src: props.person.src, size: 32 }),
        h('div', null, h('div', { className: 'body-strong' }, props.person.name), h('div', { className: 'caption tt-task__soft' }, props.person.role))) : null,
      h('div', { className: 'tt-task__what' },
        h('div', { className: 'tt-task__title' }, props.icon ? h(Icon, { name: props.icon, size: 18 }) : null, h('span', null, props.title)),
        h('div', { className: 'tt-task__meta' }, props.people ? h(AvatarStack, { people: props.people, size: 24 }) : null, props.date ? h('span', { className: 'caption tt-task__soft tt-num' }, props.date) : null)),
      h('div', { className: 'tt-task__foot' },
        a ? h('span', { className: 'tt-task__assignee' }, h(Avatar, { name: a.name, src: a.src, size: 28 }), h('span', { className: 'caption' }, props.status || a.status)) : h('span'),
        h('span', { className: 'tt-task__actions' }, (props.actions || []).map(function (x, i) {
          return h(IconButton, { key: i, icon: x.icon, label: x.label, size: 'sm', variant: x.primary ? (active ? 'ink' : 'inverse') : onBtn, onClick: x.onClick });
        }))));
  }

  function ProductTile(props) {
    return h('article', { className: cx('tt-product', props.className) },
      h('div', { className: 'tt-product__media' }, props.image ? h('img', { src: props.image, alt: '' }) : h(Icon, { name: props.icon || 'box', size: 40, strokeWidth: 1.25 })),
      h('div', { className: 'tt-product__info' },
        h('div', { className: 'label' }, props.name),
        h('div', { className: 'caption tt-subtle tt-num' }, props.price)),
      h('button', { type: 'button', className: 'tt-product__add', 'aria-label': 'Add ' + props.name + ' to cart', onClick: props.onAdd }, h(Icon, { name: 'plus', size: 16, strokeWidth: 2 })));
  }

  function CartLine(props) {
    return h('div', { className: cx('tt-cartline', props.className) },
      h('div', { className: 'tt-cartline__thumb' }, props.image ? h('img', { src: props.image, alt: '' }) : h(Icon, { name: props.icon || 'box', size: 20 })),
      h('div', { className: 'tt-cartline__info' }, h('div', { className: 'label' }, props.name), h('div', { className: 'caption tt-subtle tt-num' }, props.price)),
      h(QuantityStepper, { value: props.qty, defaultValue: props.qty == null ? 1 : undefined, onChange: props.onQty, min: 1, label: props.name + ' quantity' }),
      h('div', { className: 'tt-cartline__end' },
        h(IconButton, { icon: 'x', label: 'Remove ' + props.name, variant: 'ghost', size: 'sm', onClick: props.onRemove }),
        h('span', { className: 'caption tt-num' }, props.total)));
  }

  /* ---------- Layout & navigation ---------- */
  function TopBar(props) {
    return h('div', { className: cx('tt-topbar', props.className) },
      h('span', { className: 'tt-topbar__title' }, props.title || 'Your Schedule'),
      props.date ? h('span', { className: 'tt-datechip' }, h('span', { className: 'tt-datechip__icon' }, h(Icon, { name: 'calendar', size: 16 })), props.date) : null,
      h('div', { className: 'tt-topbar__track' }, (props.events || []).map(function (e, i) {
        return h('div', { key: i, className: cx('tt-event', e.live ? 'tt-event--live' : 'tt-event--next') },
          h(AvatarStack, { people: e.people || [], size: 32, max: 2 }),
          e.label ? h('span', { className: 'tt-event__label' }, e.label, e.time ? h('span', { className: 'tt-event__time' }, e.time) : null) : null,
          e.live ? h(IconButton, { icon: 'video', label: 'Join call', size: 'sm', variant: 'ink', onClick: e.onJoin }) : h(IconButton, { icon: 'arrow-up-right', label: 'Open event', size: 'sm', variant: 'lime', onClick: e.onOpen }));
      })),
      h(IconButton, { icon: 'arrow-up-right', label: 'Open schedule', variant: 'on-inverse', onClick: props.onExpand }));
  }

  function SideRail(props) {
    var accent = props.accent || 'inverse';
    return h('nav', { className: cx('tt-rail', 'tt-rail--' + accent, props.showLabels && 'tt-rail--labels', props.className), 'aria-label': props.label || 'Modules' },
      (props.items || []).map(function (it, i) {
        return h('button', { key: i, type: 'button', className: cx('tt-rail__item', it.active && 'is-active'), 'aria-current': it.active ? 'page' : undefined, 'aria-label': props.showLabels ? undefined : it.label, title: it.label, onClick: function () { props.onSelect && props.onSelect(it, i); } },
          h('span', { className: 'tt-rail__disc' }, h(Icon, { name: it.icon, size: 18 })),
          props.showLabels ? h('span', { className: 'tt-rail__label' }, it.label) : null);
      }));
  }

  function PageHeader(props) {
    return h('header', { className: cx('tt-pagehead', props.className) },
      props.onBack ? h(IconButton, { icon: 'arrow-left', label: 'Back', onClick: props.onBack }) : null,
      h('div', { className: 'tt-pagehead__titles' },
        h('h1', { className: 'display' }, props.title),
        props.subtitle ? h('div', { className: 'title tt-pagehead__sub' }, props.subtitle) : null),
      props.action ? h('div', { className: 'tt-pagehead__action' }, props.action) : null,
      props.stats && props.stats.length ? h('div', { className: 'tt-pagehead__stats' }, props.stats.map(function (s, i) { return h(Stat, Object.assign({ key: i }, s)); })) : null,
      props.children);
  }

  function SectionHeader(props) {
    var filters = props.filters || [];
    var s = useControllable(props.active, filters[0], props.onFilter);
    return h('div', { className: cx('tt-section', props.className) },
      h('div', { className: 'tt-section__title' },
        h('h2', { className: 'title' }, props.title),
        props.count != null ? h('span', { className: 'tt-section__count' }, h('span', { className: 'tt-num' }, props.count), props.countLabel ? h('span', { className: 'tt-section__unit' }, props.countLabel) : null) : null),
      h('div', { className: 'tt-section__tools', role: 'toolbar', 'aria-label': props.title + ' filters' },
        props.onSearch !== false ? h(IconButton, { icon: 'search', label: 'Search ' + props.title, size: 'sm', onClick: props.onSearch || undefined }) : null,
        props.onFilterMenu !== false ? h(IconButton, { icon: 'sliders', label: 'Filter options', size: 'sm', onClick: props.onFilterMenu || undefined }) : null,
        filters.map(function (f) { return h(Chip, { key: f, selected: s[0] === f, onClick: function () { s[1](f); } }, f); })),
      props.children);
  }

  function Panel(props) {
    var tone = props.tone || 'outline';
    return h('section', { className: cx('tt-panel', 'tt-panel--' + tone, props.className) },
      props.title ? h('header', { className: 'tt-panel__head' },
        props.icon ? h('span', { className: 'tt-panel__icon' }, h(Icon, { name: props.icon, size: 18 })) : null,
        h('h3', { className: 'heading' }, props.title),
        props.count != null ? h('span', { className: 'tt-panel__count' }, props.count) : null,
        props.action ? h('span', { className: 'tt-panel__action' }, props.action) : null) : null,
      h('div', { className: 'tt-panel__body' }, props.children));
  }

  function ActionBar(props) {
    return h('div', { className: cx('tt-actionbar', props.className) },
      h('div', { className: 'tt-actionbar__lead' }, props.lead),
      h('div', { className: 'tt-actionbar__actions' }, (props.actions || []).map(function (a, i) {
        return h(Button, { key: i, variant: a.variant || 'outline', size: 'sm', icon: a.icon, onClick: a.onClick }, a.label);
      })));
  }

  /* ---------- AI agent ---------- */
  function AgentMark(props) {
    return h('span', { className: cx('tt-agentmark', props.busy && 'is-busy'), style: props.size ? { width: props.size, height: props.size } : undefined, 'aria-hidden': true }, h(Icon, { name: 'spark', size: Math.round((props.size || 32) * 0.56) }));
  }

  function AgentComposer(props) {
    var s = useControllable(props.value, props.defaultValue || '', props.onChange);
    var v = s[0], set = s[1];
    function submit(e) { e.preventDefault(); if (v.trim() && props.onSubmit) props.onSubmit(v); }
    return h('form', { className: cx('tt-composer', props.className), onSubmit: submit },
      h('div', { className: 'tt-composer__box' },
        h(AgentMark, { busy: props.busy }),
        h('textarea', { rows: props.rows || 2, value: v, placeholder: props.placeholder || 'Describe a workflow, or ask the agent to do something…', 'aria-label': 'Message the Tectonic agent', onChange: function (e) { set(e.target.value); }, onKeyDown: function (e) { if (e.key === 'Enter' && !e.shiftKey) submit(e); } }),
        h('div', { className: 'tt-composer__tools' },
          h(IconButton, { icon: 'paperclip', label: 'Attach a file', variant: 'ghost', size: 'sm' }),
          h(IconButton, { icon: 'mic', label: 'Dictate', variant: 'ghost', size: 'sm' }),
          h('span', { className: 'tt-composer__hint caption' }, props.hint || 'Enter to send · Shift+Enter for a new line'),
          h(IconButton, { icon: props.busy ? 'loader' : 'send', label: props.busy ? 'Working' : 'Send', variant: 'lime', type: 'submit', disabled: props.busy || !v.trim(), className: props.busy ? 'tt-spin' : undefined }))),
      props.suggestions && props.suggestions.length ? h('div', { className: 'tt-composer__suggest' }, props.suggestions.map(function (sg) {
        return h('button', { key: sg, type: 'button', className: 'tt-suggest', onClick: function () { props.onSuggestion ? props.onSuggestion(sg) : set(sg); } }, h(Icon, { name: 'spark', size: 12 }), sg);
      })) : null);
  }

  function AgentMessage(props) {
    var agent = (props.from || 'agent') === 'agent';
    var stepIcon = { done: 'check', running: 'loader', todo: 'minus', failed: 'x' };
    return h('div', { className: cx('tt-msg', agent ? 'tt-msg--agent' : 'tt-msg--user', props.className) },
      agent ? h(AgentMark, { busy: props.busy }) : h(Avatar, { name: props.name, src: props.avatarSrc, size: 32 }),
      h('div', { className: 'tt-msg__main' },
        h('div', { className: 'tt-msg__head' }, h('span', { className: cx('label', agent && 'tt-lime') }, props.name || (agent ? 'Tectonic Agent' : 'You')), props.time ? h('span', { className: 'caption tt-subtle' }, props.time) : null),
        h('div', { className: 'tt-msg__body body' }, props.children),
        props.steps && props.steps.length ? h('ol', { className: 'tt-steps' }, props.steps.map(function (st, i) {
          var status = st.status || 'done';
          return h('li', { key: i, className: 'tt-step tt-step--' + status },
            h('span', { className: cx('tt-step__icon', status === 'running' && 'tt-spin') }, h(Icon, { name: stepIcon[status], size: 12, strokeWidth: 2.25 })),
            h('span', null, st.label), st.detail ? h('span', { className: 'mono tt-subtle tt-step__detail' }, st.detail) : null);
        })) : null,
        props.actions && props.actions.length ? h('div', { className: 'tt-msg__actions' }, props.actions.map(function (a, i) {
          return h(Button, { key: i, size: 'sm', variant: a.primary ? 'primary' : 'outline', icon: a.icon, onClick: a.onClick }, a.label);
        })) : null));
  }

  function ModuleCard(props) {
    var status = props.status || 'ready';
    var map = { ready: ['positive', 'Ready'], building: ['caution', 'Building'], draft: ['neutral', 'Draft'], error: ['danger', 'Needs input'] };
    var m = map[status] || map.ready;
    return h('article', { className: cx('tt-card tt-card--outline tt-notch tt-module', props.className) },
      h(Notch, null, h(IconButton, { icon: 'arrow-up-right', label: 'Open ' + props.name, size: 'sm', onClick: props.onOpen })),
      h('span', { className: 'tt-module__icon' }, h(Icon, { name: props.icon || 'layers', size: 20 })),
      h('div', null, h('h3', { className: 'heading' }, props.name), h('p', { className: 'caption tt-muted tt-module__desc' }, props.description)),
      h('div', { className: 'tt-module__foot' },
        h(StatusPill, { tone: m[0], className: status === 'building' ? 'tt-spin' : undefined, icon: status === 'building' ? 'loader' : status === 'ready' ? 'check' : undefined }, props.statusLabel || m[1]),
        h('span', { className: 'caption tt-subtle' }, (props.meta || []).join(' · '))));
  }


  /* ---------- Forms ---------- */
  var fieldSeq = 0;
  function useId(prefix) { var r = React.useRef(null); if (r.current === null) r.current = prefix + '-' + (++fieldSeq); return r.current; }

  function TextField(props) {
    var autoId = useId('tt-field'); var id = props.id || autoId;
    var rest = omit(props, ['label', 'hint', 'error', 'prefix', 'suffix', 'className', 'id', 'multiline']);
    var describedBy = props.error || props.hint ? id + '-msg' : undefined;
    var control = props.multiline
      ? h('textarea', Object.assign({ id: id, rows: 3, 'aria-invalid': !!props.error, 'aria-describedby': describedBy }, rest))
      : h('input', Object.assign({ id: id, type: 'text', 'aria-invalid': !!props.error, 'aria-describedby': describedBy }, rest));
    return h('div', { className: cx('tt-field', props.error && 'is-error', props.className) },
      props.label ? h('label', { htmlFor: id, className: 'tt-field__label' }, props.label) : null,
      h('div', { className: cx('tt-field__box', props.multiline && 'is-multi') },
        props.prefix ? h('span', { className: 'tt-field__affix' }, props.prefix) : null, control,
        props.suffix ? h('span', { className: 'tt-field__affix' }, props.suffix) : null),
      props.error || props.hint ? h('div', { id: describedBy, className: 'tt-field__msg' }, props.error ? h(Icon, { name: 'alert', size: 14 }) : null, props.error || props.hint) : null);
  }

  function Select(props) {
    var autoId = useId('tt-select'); var id = props.id || autoId;
    var rest = omit(props, ['label', 'hint', 'options', 'className', 'id']);
    return h('div', { className: cx('tt-field', props.className) },
      props.label ? h('label', { htmlFor: id, className: 'tt-field__label' }, props.label) : null,
      h('div', { className: 'tt-field__box tt-select' },
        h('select', Object.assign({ id: id }, rest), (props.options || []).map(function (o) {
          var v = typeof o === 'string' ? o : o.value, l = typeof o === 'string' ? o : o.label;
          return h('option', { key: v, value: v }, l);
        })),
        h(Icon, { name: 'chevron-down', size: 16, className: 'tt-select__chev' })),
      props.hint ? h('div', { className: 'tt-field__msg' }, props.hint) : null);
  }

  function Switch(props) {
    var s = useControllable(props.checked, !!props.defaultChecked, props.onChange);
    return h('label', { className: cx('tt-switch', props.className) },
      h('button', { type: 'button', role: 'switch', 'aria-checked': !!s[0], disabled: props.disabled, className: 'tt-switch__track', onClick: function () { s[1](!s[0]); } }, h('span', { className: 'tt-switch__knob' })),
      props.label ? h('span', { className: 'tt-switch__label' }, props.label) : null);
  }

  function Tabs(props) {
    var items = props.items || [];
    var first = items.length ? (items[0].id || items[0].label) : undefined;
    var s = useControllable(props.value, first, props.onChange);
    return h('div', { className: cx('tt-tabs', props.className), role: 'tablist', 'aria-label': props.label },
      items.map(function (it) {
        var id = it.id || it.label, on = s[0] === id;
        return h('button', { key: id, type: 'button', role: 'tab', 'aria-selected': on, className: cx('tt-tab', on && 'is-selected'), onClick: function () { s[1](id); } },
          it.icon ? h(Icon, { name: it.icon, size: 16 }) : null, it.label,
          it.count != null ? h('span', { className: 'tt-tab__count' }, it.count) : null);
      }));
  }

  /* ---------- Records ---------- */
  function Alert(props) {
    var tone = props.tone || 'info';
    var icon = props.icon || { info: 'info', positive: 'check-circle', warning: 'alert', danger: 'alert', agent: 'spark' }[tone];
    return h('div', { className: cx('tt-alert', 'tt-alert--' + tone, props.className), role: tone === 'danger' || tone === 'warning' ? 'alert' : 'status' },
      h('span', { className: 'tt-alert__icon' }, h(Icon, { name: icon, size: 18 })),
      h('div', { className: 'tt-alert__main' },
        props.title ? h('div', { className: 'body-strong' }, props.title) : null,
        props.children ? h('div', { className: 'tt-alert__text' }, props.children) : null),
      props.action ? h('div', { className: 'tt-alert__action' }, props.action) : null,
      props.onDismiss ? h(IconButton, { icon: 'x', label: 'Dismiss', variant: 'ghost', size: 'sm', onClick: props.onDismiss }) : null);
  }

  function RecordHeader(props) {
    return h('header', { className: cx('tt-record', props.className) },
      h('div', { className: 'tt-record__top' },
        h('div', { className: 'tt-record__titles' },
          h('div', { className: 'tt-record__id' }, props.icon ? h(Icon, { name: props.icon, size: 16 }) : null, h('span', { className: 'mono' }, props.id), props.status ? h(StatusPill, { tone: props.statusTone || 'neutral' }, props.status) : null),
          h('h1', { className: 'title' }, props.title)),
        props.actions ? h('div', { className: 'tt-record__actions' }, props.actions) : null),
      props.meta && props.meta.length ? h('dl', { className: 'tt-record__meta' }, props.meta.map(function (m, i) {
        return h('div', { key: i }, h('dt', null, m.label), h('dd', { className: 'tt-num' }, m.value));
      })) : null);
  }

  function StageTracker(props) {
    var steps = props.steps || [];
    var icon = { done: 'check', blocked: 'x' };
    return h('ol', { className: cx('tt-stages', props.className), 'aria-label': props.label || 'Progress' },
      steps.map(function (st, i) {
        var status = st.status || 'todo';
        return h('li', { key: i, className: 'tt-stage tt-stage--' + status, 'aria-current': status === 'current' ? 'step' : undefined },
          h('span', { className: 'tt-stage__dot' }, icon[status] ? h(Icon, { name: icon[status], size: 14, strokeWidth: 2.25 }) : null),
          h('span', { className: 'tt-stage__text' }, h('span', { className: 'label' }, st.label), st.caption ? h('span', { className: 'caption tt-subtle' }, st.caption) : null));
      }));
  }

  function BoardColumn(props) {
    return h('section', { className: cx('tt-column', props.className) },
      h('header', { className: 'tt-column__head' },
        h('h3', { className: 'label' }, props.title),
        props.count != null ? h('span', { className: 'tt-column__count' }, props.count) : null,
        props.onAdd ? h(IconButton, { icon: 'plus', label: 'Add to ' + props.title, variant: 'ghost', size: 'sm', onClick: props.onAdd }) : null),
      h('div', { className: 'tt-column__body' }, props.children));
  }

  function WorkItemCard(props) {
    var prio = { high: ['danger', 'High'], medium: ['warning', 'Medium'], low: ['neutral', 'Low'] }[props.priority];
    return h('article', { className: cx('tt-workitem', props.active && 'is-active', props.className) },
      h('div', { className: 'tt-workitem__top' }, h('span', { className: 'mono tt-subtle' }, props.id), prio ? h(StatusPill, { tone: prio[0] }, prio[1]) : null),
      h('div', { className: 'body-strong' }, props.title),
      props.subtitle ? h('div', { className: 'caption tt-muted' }, props.subtitle) : null,
      props.progress != null ? h(ProgressBar, { value: props.progress, size: 'sm', tone: props.progressTone, label: props.progressLabel, valueLabel: props.progressValue }) : null,
      h('div', { className: 'tt-workitem__foot' },
        props.due ? h('span', { className: cx('caption tt-workitem__due', props.overdue && 'is-overdue') }, h(Icon, { name: 'clock', size: 14 }), props.due) : h('span'),
        props.people ? h(AvatarStack, { people: props.people, size: 24 }) : null));
  }

  function ActivityFeed(props) {
    return h('ol', { className: cx('tt-feed', props.className) }, (props.items || []).map(function (it, i) {
      return h('li', { key: i, className: 'tt-feed__item' },
        it.agent ? h(AgentMark, { size: 28 }) : h('span', { className: 'tt-feed__icon' }, it.who && !it.icon ? h(Avatar, { name: it.who, size: 28 }) : h(Icon, { name: it.icon || 'edit', size: 14 })),
        h('div', { className: 'tt-feed__main' },
          h('div', { className: 'body' }, h('span', { className: cx('body-strong', it.agent && 'tt-lime') }, it.agent ? 'Tectonic Agent' : it.who), ' ', it.action, it.target ? h('span', { className: 'body-strong' }, ' ', it.target) : null),
          h('div', { className: 'caption tt-subtle' }, it.time)));
    }));
  }

  /* ---------- Modules ---------- */
  function ModuleGrid(props) {
    return h('div', { className: cx('tt-modgrid', props.className) },
      (props.suites || []).map(function (s) {
        return h('section', { key: s.name, className: 'tt-suite' },
          h('h3', { className: 'tt-suite__name' }, s.name),
          h('div', { className: 'tt-suite__tiles' }, s.modules.map(function (m) {
            return h('button', { key: m.name, type: 'button', className: cx('tt-modtile', !m.installed && 'is-available'), onClick: function () { props.onOpen && props.onOpen(m); } },
              h('span', { className: 'tt-modtile__icon' }, h(Icon, { name: m.icon || 'layers', size: 20 })),
              h('span', { className: 'tt-modtile__text' }, h('span', { className: 'label' }, m.name), h('span', { className: 'caption tt-subtle' }, m.installed ? (m.caption || 'Installed') : 'Add module')),
              m.badge != null ? h('span', { className: 'tt-modtile__badge' }, m.badge) : null);
          })));
      }),
      props.onBuild !== false ? h('button', { type: 'button', className: 'tt-buildtile', onClick: props.onBuild || undefined },
        h(AgentMark, { size: 40 }),
        h('span', { className: 'tt-buildtile__text' }, h('span', { className: 'heading' }, props.buildTitle || 'Describe a new module'), h('span', { className: 'caption' }, props.buildCaption || 'Tell the agent how your team works. It builds the tables, screens and rules.')),
        h(Icon, { name: 'arrow-up-right', size: 20 })) : null);
  }

  /* ---------- Charts ---------- */
  var SLOTS = 6;
  function slot(i) { return 'var(--chart-' + ((i % SLOTS) + 1) + ')'; }
  function useWidth(initial) {
    var ref = React.useRef(null), st = useState(initial || 600);
    React.useLayoutEffect(function () {
      var el = ref.current; if (!el) return;
      var set = function () { var w = el.clientWidth; if (w && Math.abs(w - st[0]) > 1) st[1](w); };
      set();
      if (typeof ResizeObserver === 'undefined') return;
      var ro = new ResizeObserver(set); ro.observe(el); return function () { ro.disconnect(); };
    }, []);
    return [ref, st[0]];
  }
  function niceTicks(max, count) {
    if (!(max > 0)) return [0, 1];
    var raw = max / (count || 4), mag = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / mag;
    var step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
    var out = []; for (var v = 0; v <= max + step * 0.001; v += step) out.push(+v.toFixed(10));
    if (out[out.length - 1] < max) out.push(out[out.length - 1] + step);
    return out;
  }
  function compact(v) {
    var a = Math.abs(v);
    if (a >= 1e6) return (v / 1e6).toFixed(a % 1e6 ? 1 : 0).replace(/\.0$/, '') + 'M';
    if (a >= 1e3) return (v / 1e3).toFixed(a % 1e3 ? 1 : 0).replace(/\.0$/, '') + 'K';
    return String(v);
  }
  function Legend(props) {
    return h('div', { className: 'tt-legend' }, props.series.map(function (s, i) {
      return h('span', { key: s.name, className: 'tt-legend__item' }, h('i', { style: { background: s.color || slot(i) } }), s.name);
    }));
  }
  function DataTableSr(props) {
    return h('table', { className: 'tt-sr' }, h('caption', null, props.title || 'Chart data'),
      h('thead', null, h('tr', null, h('th', null, ''), props.series.map(function (s) { return h('th', { key: s.name }, s.name); }))),
      h('tbody', null, props.labels.map(function (l, i) {
        return h('tr', { key: i }, h('th', null, l), props.series.map(function (s) { return h('td', { key: s.name }, props.format(s.values[i])); }));
      })));
  }
  function Tooltip(props) {
    if (!props.open) return null;
    var left = Math.min(Math.max(props.x, 80), props.width - 80);
    return h('div', { className: 'tt-tip', style: { left: left, top: props.y } },
      h('div', { className: 'tt-tip__title' }, props.title),
      props.rows.map(function (r, i) {
        return h('div', { key: i, className: 'tt-tip__row' }, h('i', { style: { background: r.color } }), h('span', null, r.name), h('b', { className: 'tt-num' }, r.value));
      }));
  }

  function LineChart(props) {
    var labels = props.labels || [], series = props.series || [];
    var height = props.height || 240, fmt = props.format || compact;
    var w = useWidth(props.width), ref = w[0], width = w[1];
    var hov = useState(null), hi = hov[0];
    var pad = { t: 12, r: series.length > 1 && series.length <= 4 ? 84 : 16, b: 28, l: 44 };
    var all = []; series.forEach(function (s) { all = all.concat(s.values); });
    var ticks = niceTicks(Math.max.apply(null, all.concat([0])), 4), ymax = ticks[ticks.length - 1];
    var iw = Math.max(10, width - pad.l - pad.r), ih = height - pad.t - pad.b;
    var x = function (i) { return pad.l + (labels.length < 2 ? iw / 2 : (i * iw) / (labels.length - 1)); };
    var y = function (v) { return pad.t + ih - (v / ymax) * ih; };
    var path = function (vals) { return vals.map(function (v, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); }).join(''); };
    var area = props.area && series.length === 1;
    // end labels, pushed apart so they never collide
    var ends = series.map(function (s, i) { return { i: i, y: y(s.values[s.values.length - 1]) }; }).sort(function (a, b) { return a.y - b.y; });
    for (var k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 16) ends[k].y = ends[k - 1].y + 16;
    var endY = {}; ends.forEach(function (e) { endY[e.i] = e.y; });
    var every = Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor(iw / 64))));
    function move(e) {
      var r = e.currentTarget.getBoundingClientRect(), mx = e.clientX - r.left;
      var i = Math.round(((mx - pad.l) / iw) * (labels.length - 1));
      hov[1](Math.max(0, Math.min(labels.length - 1, i)));
    }
    return h('figure', { className: cx('tt-chart', props.className) },
      props.title ? h('figcaption', { className: 'tt-chart__head' }, h('span', { className: 'label' }, props.title), props.subtitle ? h('span', { className: 'caption tt-subtle' }, props.subtitle) : null) : null,
      series.length > 1 ? h(Legend, { series: series }) : null,
      h('div', { className: 'tt-chart__plot', ref: ref, style: { height: height } },
        h('svg', { width: width, height: height, role: 'img', 'aria-label': props.title || 'Line chart', onMouseMove: move, onMouseLeave: function () { hov[1](null); } },
          ticks.map(function (t) { return h('g', { key: t }, h('line', { x1: pad.l, x2: pad.l + iw, y1: y(t), y2: y(t), className: t === 0 ? 'tt-axis' : 'tt-grid' }), h('text', { x: pad.l - 8, y: y(t) + 4, textAnchor: 'end', className: 'tt-tick' }, fmt(t))); }),
          labels.map(function (l, i) { return i % every === 0 || i === labels.length - 1 ? h('text', { key: i, x: x(i), y: height - 8, textAnchor: 'middle', className: 'tt-tick' }, l) : null; }),
          hi != null ? h('line', { x1: x(hi), x2: x(hi), y1: pad.t, y2: pad.t + ih, className: 'tt-crosshair' }) : null,
          series.map(function (s, si) {
            var c = s.color || slot(si), last = s.values.length - 1;
            return h('g', { key: s.name },
              area ? h('path', { d: path(s.values) + 'L' + x(last) + ' ' + y(0) + 'L' + x(0) + ' ' + y(0) + 'Z', style: { fill: c, opacity: 0.12 } }) : null,
              h('path', { d: path(s.values), style: { stroke: c }, className: 'tt-line' }),
              h('circle', { cx: x(hi != null ? hi : last), cy: y(s.values[hi != null ? hi : last]), r: 4, style: { fill: c }, className: 'tt-dot' }),
              pad.r > 16 ? h('text', { x: x(last) + 10, y: endY[si] + 4, className: 'tt-endlabel' }, s.name) : null);
          })),
        h(Tooltip, { open: hi != null, x: hi != null ? x(hi) : 0, y: pad.t, width: width, title: hi != null ? labels[hi] : '', rows: hi != null ? series.map(function (s, i) { return { name: s.name, color: s.color || slot(i), value: fmt(s.values[hi]) }; }) : [] })),
      h(DataTableSr, { title: props.title, labels: labels, series: series, format: fmt }));
  }

  function BarChart(props) {
    var labels = props.labels || [], series = props.series || [];
    var height = props.height || 240, fmt = props.format || compact, stacked = !!props.stacked;
    var w = useWidth(props.width), ref = w[0], width = w[1];
    var hov = useState(null), hi = hov[0];
    var pad = { t: 20, r: 12, b: 28, l: 44 };
    var totals = labels.map(function (_, i) { return series.reduce(function (a, s) { return a + (s.values[i] || 0); }, 0); });
    var maxv = stacked ? Math.max.apply(null, totals.concat([0])) : Math.max.apply(null, [0].concat.apply([], series.map(function (s) { return s.values; })));
    var ticks = niceTicks(maxv, 4), ymax = ticks[ticks.length - 1];
    var iw = Math.max(10, width - pad.l - pad.r), ih = height - pad.t - pad.b, band = iw / Math.max(1, labels.length);
    var groups = stacked ? 1 : series.length, gap = 2;
    var bw = Math.min(24, (band * 0.7 - gap * (groups - 1)) / groups);
    var y = function (v) { return pad.t + ih - (v / ymax) * ih; };
    // 4px rounded data end, square at the baseline
    function bar(x0, y0, wdt, y1, roundTop) {
      var r = Math.min(4, wdt / 2, Math.abs(y1 - y0));
      if (!roundTop || r <= 0) return 'M' + x0 + ' ' + y0 + 'H' + (x0 + wdt) + 'V' + y1 + 'H' + x0 + 'Z';
      return 'M' + x0 + ' ' + y0 + 'V' + (y1 + r) + 'Q' + x0 + ' ' + y1 + ' ' + (x0 + r) + ' ' + y1 + 'H' + (x0 + wdt - r) + 'Q' + (x0 + wdt) + ' ' + y1 + ' ' + (x0 + wdt) + ' ' + (y1 + r) + 'V' + y0 + 'Z';
    }
    var every = Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor(iw / 48))));
    return h('figure', { className: cx('tt-chart', props.className) },
      props.title ? h('figcaption', { className: 'tt-chart__head' }, h('span', { className: 'label' }, props.title), props.subtitle ? h('span', { className: 'caption tt-subtle' }, props.subtitle) : null) : null,
      series.length > 1 ? h(Legend, { series: series }) : null,
      h('div', { className: 'tt-chart__plot', ref: ref, style: { height: height } },
        h('svg', { width: width, height: height, role: 'img', 'aria-label': props.title || 'Bar chart', onMouseLeave: function () { hov[1](null); } },
          ticks.map(function (t) { return h('g', { key: t }, h('line', { x1: pad.l, x2: pad.l + iw, y1: y(t), y2: y(t), className: t === 0 ? 'tt-axis' : 'tt-grid' }), h('text', { x: pad.l - 8, y: y(t) + 4, textAnchor: 'end', className: 'tt-tick' }, fmt(t))); }),
          labels.map(function (l, i) {
            var cx0 = pad.l + band * i + band / 2, gw = stacked ? bw : groups * bw + (groups - 1) * gap, x0 = cx0 - gw / 2, acc = 0;
            var marks = series.map(function (s, si) {
              var v = s.values[i] || 0, c = s.color || (series.length === 1 && props.highlight != null ? (i === props.highlight ? slot(0) : 'var(--chart-muted)') : slot(si));
              if (stacked) {
                var base = acc; acc += v;
                var topSeg = si === series.length - 1 || series.slice(si + 1).every(function (z) { return !(z.values[i] > 0); });
                var y0 = y(base) - (si && base > 0 ? gap : 0);
                return v > 0 ? h('path', { key: si, d: bar(x0, y0, bw, y(acc), topSeg), style: { fill: c } }) : null;
              }
              return h('path', { key: si, d: bar(x0 + si * (bw + gap), y(0), bw, y(v), true), style: { fill: c } });
            });
            var showVal = series.length === 1 && props.valueLabels !== false && labels.length <= 12;
            return h('g', { key: i, className: hi === i ? 'is-hover' : undefined },
              h('rect', { x: pad.l + band * i, y: pad.t, width: band, height: ih, className: 'tt-band', onMouseEnter: function () { hov[1](i); } }),
              marks,
              showVal ? h('text', { x: cx0, y: y(series[0].values[i]) - 6, textAnchor: 'middle', className: 'tt-vallabel' }, fmt(series[0].values[i])) : null,
              i % every === 0 ? h('text', { x: cx0, y: height - 8, textAnchor: 'middle', className: 'tt-tick' }, l) : null);
          }),
          props.target != null ? h('g', null, h('line', { x1: pad.l, x2: pad.l + iw, y1: y(props.target), y2: y(props.target), className: 'tt-target' }), h('text', { x: pad.l + iw, y: y(props.target) - 6, textAnchor: 'end', className: 'tt-tick' }, props.targetLabel || 'Target')) : null),
        h(Tooltip, { open: hi != null, x: hi != null ? pad.l + band * hi + band / 2 : 0, y: pad.t, width: width, title: hi != null ? labels[hi] : '', rows: hi != null ? series.map(function (s, si) { return { name: s.name, color: s.color || slot(si), value: fmt(s.values[hi]) }; }).concat(stacked && series.length > 1 ? [{ name: 'Total', color: 'transparent', value: fmt(totals[hi]) }] : []) : [] })),
      h(DataTableSr, { title: props.title, labels: labels, series: series, format: fmt }));
  }

  function Sparkline(props) {
    var v = props.values || [], wd = props.width || 96, ht = props.height || 32;
    var min = Math.min.apply(null, v), max = Math.max.apply(null, v), span = max - min || 1, p = 5;
    var x = function (i) { return p + (i * (wd - p * 2)) / Math.max(1, v.length - 1); };
    var y = function (val) { return p + (ht - p * 2) * (1 - (val - min) / span); };
    var d = v.map(function (val, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(val).toFixed(1); }).join('');
    var c = props.color || slot(0), last = v.length - 1;
    return h('svg', { className: cx('tt-spark', props.className), width: wd, height: ht, role: 'img', 'aria-label': props.label || ('Trend from ' + v[0] + ' to ' + v[last]) },
      h('path', { d: d, className: 'tt-line', style: { stroke: c } }),
      h('circle', { cx: x(last), cy: y(v[last]), r: 4, className: 'tt-dot', style: { fill: c } }));
  }

  function ProgressBar(props) {
    var max = props.max || 100, pct = Math.max(0, Math.min(100, ((props.value || 0) / max) * 100));
    var tone = props.tone || 'lime';
    return h('div', { className: cx('tt-progress', 'tt-progress--' + tone, props.size === 'sm' && 'tt-progress--sm', props.className) },
      props.label || props.valueLabel ? h('div', { className: 'tt-progress__head' }, h('span', null, props.label), h('span', { className: 'tt-num' }, props.valueLabel != null ? props.valueLabel : Math.round(pct) + '%')) : null,
      h('div', { className: 'tt-progress__track', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': props.value, 'aria-label': props.label || 'Progress' },
        h('div', { className: 'tt-progress__fill', style: { width: pct + '%' } })));
  }

  function BreakdownBar(props) {
    var items = props.items || [], fmt = props.format || compact;
    var total = items.reduce(function (a, it) { return a + it.value; }, 0) || 1;
    return h('figure', { className: cx('tt-breakdown', props.className) },
      props.title ? h('figcaption', { className: 'tt-chart__head' }, h('span', { className: 'label' }, props.title), props.total ? h('span', { className: 'body-strong tt-num' }, props.total) : null) : null,
      h('div', { className: 'tt-breakdown__bar', role: 'img', 'aria-label': items.map(function (it) { return it.label + ' ' + Math.round((it.value / total) * 100) + '%'; }).join(', ') },
        items.map(function (it, i) { return h('span', { key: i, style: { flexGrow: it.value, background: it.color || slot(i) }, title: it.label }); })),
      h('ul', { className: 'tt-breakdown__legend' }, items.map(function (it, i) {
        return h('li', { key: i }, h('i', { style: { background: it.color || slot(i) } }), h('span', { className: 'tt-breakdown__name' }, it.label), h('span', { className: 'tt-num tt-muted' }, Math.round((it.value / total) * 100) + '%'), h('b', { className: 'tt-num' }, fmt(it.value)));
      })));
  }

  function KpiCard(props) {
    return h('div', { className: cx('tt-kpi', props.className) },
      h('div', { className: 'tt-kpi__head' }, props.icon ? h('span', { className: 'tt-kpi__icon' }, h(Icon, { name: props.icon, size: 16 })) : null, h('span', { className: 'label tt-muted' }, props.label)),
      h('div', { className: 'tt-kpi__row' },
        h('span', { className: 'tt-kpi__value' }, props.value),
        props.trend ? h(Sparkline, { values: props.trend, color: props.trendColor, label: props.label + ' trend' }) : null),
      props.delta != null || props.caption ? h('div', { className: 'tt-kpi__foot' },
        props.delta != null ? h('span', { className: 'tt-delta tt-delta--' + (props.deltaTone || 'positive') }, h(Icon, { name: (props.direction || (String(props.delta).trim().charAt(0) === '-' || String(props.delta).trim().charAt(0) === '\u2212' ? 'down' : 'up')) === 'down' ? 'trend-down' : 'trend-up', size: 12, strokeWidth: 2 }), props.delta) : null,
        props.caption ? h('span', { className: 'caption tt-subtle' }, props.caption) : null) : null);
  }

  var api = {
    Icon: Icon, Button: Button, IconButton: IconButton, Chip: Chip, SearchField: SearchField, Checkbox: Checkbox,
    QuantityStepper: QuantityStepper, Avatar: Avatar, AvatarStack: AvatarStack, StatusPill: StatusPill, HeatMeter: HeatMeter,
    Stat: Stat, DataTable: DataTable, Totals: Totals, LeadCard: LeadCard, TaskCard: TaskCard, ProductTile: ProductTile,
    CartLine: CartLine, TopBar: TopBar, SideRail: SideRail, PageHeader: PageHeader, SectionHeader: SectionHeader,
    Panel: Panel, ActionBar: ActionBar, AgentComposer: AgentComposer, AgentMessage: AgentMessage, ModuleCard: ModuleCard,
    AgentMark: AgentMark, TextField: TextField, Select: Select, Switch: Switch, Tabs: Tabs, Alert: Alert, RecordHeader: RecordHeader,
    StageTracker: StageTracker, BoardColumn: BoardColumn, WorkItemCard: WorkItemCard, ActivityFeed: ActivityFeed, ModuleGrid: ModuleGrid,
    LineChart: LineChart, BarChart: BarChart, Sparkline: Sparkline, ProgressBar: ProgressBar, BreakdownBar: BreakdownBar, KpiCard: KpiCard, compact: compact
  };
  window.Tectonic = Object.assign(window.Tectonic || {}, api);
})();
