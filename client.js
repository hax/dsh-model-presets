window.__ModuleLoader__.load({
  id: 'dsh-model-presets',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    let primitives = {}
    try { primitives = require('@deepseek-ai/dsh-client-ui-primitives') } catch { primitives = {} }
    let ReactDOM = null
    try { ReactDOM = require('react-dom') } catch { ReactDOM = null }

    try { window.__dshModelPresets = { loaded: true, at: Date.now() } } catch { /* ignore */ }
    if (typeof console !== 'undefined') console.info('[model-presets] module loaded')

    const STORAGE_KEY = 'dsh.modelPresets.v1'
    const MAX_SAMPLES = 300
    const NS = 'modelPresets'

    /* ------------------------------------------------------------------ i18n */

    const DICTS = {
      zh: {
        trigger: '组合',
        title: '模型预设',
        subtitle: '点一条同时应用模型 / 强度 / 团队 / 权限',
        noSession: '未选中会话',
        sectionStarred: '已收藏 · 你的顺序',
        sectionCurrent: '当前',
        sectionRecent: '最近',
        sectionFrequent: '高频',
        star: '收藏',
        edit: '编辑',
        cancel: '取消',
        confirm: '确认',
        namePlaceholder: 'model@provider',
        letterTitle: '快捷字母（可留空）',
        team: '团队',
        current: '当前',
        empty: '还没有收藏。选一个模型后回来点「收藏」。',
        directoryError: '模型目录不可用',
        selectFailed: '选择模型失败',
        permReadOnly: '只读',
        permWorkspace: '工作区',
        permFull: '完全',
        permAuto: '自动审查',
        permCustom: '自定义',
        displayText: '文字',
        displayIcon: '图标',
        displayBoth: '两者',
      },
      en: {
        trigger: 'Presets',
        title: 'Model presets',
        subtitle: 'One click applies model, effort, team and permission',
        noSession: 'No session selected',
        sectionStarred: 'Starred · your order',
        sectionCurrent: 'Current',
        sectionRecent: 'Recent',
        sectionFrequent: 'Frequent',
        star: 'Star',
        edit: 'Edit',
        cancel: 'Cancel',
        confirm: 'Confirm',
        namePlaceholder: 'model@provider',
        letterTitle: 'Shortcut letter (optional)',
        team: 'Team',
        current: 'Current',
        empty: 'Nothing starred yet. Pick a model, then come back and star it.',
        directoryError: 'Model catalog unavailable',
        selectFailed: 'Could not select the model',
        permReadOnly: 'Read only',
        permWorkspace: 'Workspace',
        permFull: 'Full',
        permAuto: 'Auto review',
        permCustom: 'Custom',
        displayText: 'Text',
        displayIcon: 'Icons',
        displayBoth: 'Both',
      },
    }

    /** Translate through the registered namespace, falling back to our own dictionaries. */
    function translator(ctx) {
      let bound = null
      try { bound = ctx.locale.bind(NS) } catch { bound = null }
      const dictOf = language => DICTS[String(language).toLowerCase().startsWith('zh') ? 'zh' : 'en']
      return key => {
        if (bound) {
          try {
            const text = bound(key)
            if (text !== key) return text
          } catch { /* fall through */ }
        }
        let active = 'en'
        try { active = ctx.locale.getLocale().active } catch { /* ignore */ }
        const dict = dictOf(active)
        return dict[key] ?? DICTS.en[key] ?? key
      }
    }

    function useLocaleTick(ctx) {
      const [, force] = React.useReducer(n => n + 1, 0)
      React.useEffect(() => {
        let unsubscribe = () => {}
        try { unsubscribe = ctx.locale.subscribe(force) } catch { /* ignore */ }
        return () => { try { unsubscribe() } catch { /* ignore */ } }
      }, [ctx])
    }

    /* ----------------------------------------------------------------- store */

    function emptyDb() { return { schemaVersion: 2, starred: [], usage: [], settings: { displayMode: 'both' } } }

    function loadDb() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        if (!raw) return emptyDb()
        const parsed = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object') return emptyDb()
        const mode = parsed?.settings?.displayMode
        return {
          schemaVersion: 2,
          starred: Array.isArray(parsed.starred) ? parsed.starred : [],
          usage: Array.isArray(parsed.usage) ? parsed.usage : [],
          settings: { displayMode: mode === 'text' || mode === 'icon' ? mode : 'both' },
        }
      } catch { return emptyDb() }
    }

    function saveDb(db) {
      try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db)) } catch { /* quota */ }
    }

    function keyOf(setting) {
      return [setting.provider, setting.model, setting.effort ?? '', setting.team ? '1' : '0', setting.permission ?? ''].join('\u0000')
    }

    function sameKey(a, b) { return keyOf(a) === keyOf(b) }

    function labelOf(setting, starred, providerNames) {
      const star = starred.find(p => sameKey(p.key, setting))
      if (star && star.name) return star.name
      const provider = providerNames?.[setting.provider] ?? shortProvider(setting.provider)
      return `${shortModel(setting.model)}@${provider}`
    }

    /** Provider ids may carry a route prefix; the catalog supplies the display name. */
    function shortProvider(id) {
      return String(id).replace(/^[a-z0-9-]+:\d+:/i, '')
    }

    function shortModel(id) {
      let text = String(id)
      const cut = text.lastIndexOf('/')
      if (cut >= 0) text = text.slice(cut + 1)
      return text.replace(/^agent-plan:\d+:/, '')
    }

    function decodeKey(key) {
      const parts = String(key).split('\u0000')
      return {
        provider: parts[0] ?? '',
        model: parts[1] ?? '',
        effort: parts[2] || null,
        team: parts[3] === '1',
        permission: parts[4] || null,
      }
    }

    function recordUsage(db, setting) {
      db.usage.push({ t: Date.now(), k: keyOf(setting) })
      if (db.usage.length > MAX_SAMPLES) db.usage = db.usage.slice(-MAX_SAMPLES)
    }

    function usageStats(db, now) {
      const week = now - 7 * 86400_000
      const month = now - 30 * 86400_000
      const map = new Map()
      for (const entry of db.usage) {
        if (!entry || typeof entry.t !== 'number' || typeof entry.k !== 'string') continue
        if (entry.t < month) continue
        const row = map.get(entry.k) ?? { key: entry.k, last: 0, week: 0, month: 0 }
        row.month += 1
        if (entry.t >= week) row.week += 1
        if (entry.t > row.last) row.last = entry.t
        map.set(entry.k, row)
      }
      return [...map.values()]
    }

    /** Starred → current → recent 2 → week top 5 → month top-up, de-duplicated. */
    function buildRows(db, current, groups) {
      const now = Date.now()
      const starred = [...db.starred].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      const stats = usageStats(db, now)
      const seen = new Set()
      const rows = []
      const push = (setting, section, extra) => {
        const key = keyOf(setting)
        if (seen.has(key)) return false
        // Starred are distinct by construction; every later section folds into an
        // existing row whose five-tuple matches the live setting.
        if (section !== 'star' && rows.some(row => sameSetting(row.setting, setting))) return false
        seen.add(key)
        rows.push({ key, setting, section, ...extra })
        return true
      }
      for (const star of starred) push(resolveSetting(star.key, groups), 'star', { star })
      if (current) push(resolveSetting(current, groups), 'current', {})
      const byLast = stats.filter(s => s.month > 0).sort((a, b) => b.last - a.last)
      for (const entry of byLast.slice(0, 2)) push(resolveSetting(decodeKey(entry.key), groups), 'recent', {})
      const byWeek = stats.filter(s => s.week > 0).sort((a, b) => b.week - a.week || b.last - a.last)
      let frequent = 0
      for (const entry of byWeek) {
        if (frequent >= 5) break
        if (push(resolveSetting(decodeKey(entry.key), groups), 'frequent', { count: entry.week })) frequent += 1
      }
      if (frequent < 5) {
        const byMonth = stats.filter(s => s.month > 0).sort((a, b) => b.month - a.month || b.last - a.last)
        for (const entry of byMonth) {
          if (frequent >= 5) break
          if (push(resolveSetting(decodeKey(entry.key), groups), 'frequent', { count: entry.month })) frequent += 1
        }
      }
      return rows
    }

    /* -------------------------------------------------------------------- ui */

    const ui = { open: false, tick: 0 }
    const listeners = new Set()

    function emit() {
      ui.tick += 1
      for (const listener of [...listeners]) {
        try { listener() } catch { /* ignore */ }
      }
    }

    function useUi() {
      const [, force] = React.useReducer(n => n + 1, 0)
      React.useEffect(() => {
        listeners.add(force)
        return () => { listeners.delete(force) }
      }, [])
      return ui
    }

    function inTerminal(target) {
      if (!target || typeof target.closest !== 'function') return false
      return Boolean(target.closest('.xterm, .dsh-terminal, [data-dsh-terminal]'))
    }

    function togglePanel() {
      ui.open = !ui.open
      emit()
    }

    /** The session's live setting: model/effort from the directory, team/permission from projections. */
    function readCurrentSetting(ctx, sessionId) {
      let selection = null
      try { selection = ctx.modelDirectories.directoryFor(sessionId).store.getSnapshot()?.current ?? null } catch { selection = null }
      let team = null
      let permission = null
      try {
        const projections = ctx.sessions.binding(sessionId)?.session?.projections
        if (projections) {
          const permissions = projections.faceOf('permissions').getSnapshot()
          if (permissions && typeof permissions.currentValue === 'string') permission = permissions.currentValue
          const agentTeam = projections.faceOf('agentTeam').getSnapshot()
          if (agentTeam && typeof agentTeam.enabled === 'boolean') team = agentTeam.enabled
        }
      } catch { /* projections absent */ }
      if (!selection) return null
      return { provider: selection.provider, model: selection.model, effort: selection.reasoningEffort ?? null, team, permission }
    }

    /** The effort a model falls back to when the Session stores none. */
    function defaultEffortOf(groups, setting) {
      try {
        const model = groups?.find(group => group.id === setting.provider)?.models.find(item => item.id === setting.model)
        return model?.reasoning?.defaultEffort ?? null
      } catch { return null }
    }

    /** A setting whose effort is filled from the model's declared default. */
    function resolveSetting(setting, groups) {
      if (!setting) return null
      if (setting.effort) return setting
      const effort = defaultEffortOf(groups, setting)
      return effort ? { ...setting, effort } : setting
    }

    /** Exact identity match; a field the Host cannot report (null) is not compared. */
    function sameSetting(a, b) {
      if (!a || !b) return false
      if (a.provider !== b.provider || a.model !== b.model) return false
      if ((a.effort ?? null) !== (b.effort ?? null)) return false
      if (a.team !== null && b.team !== null && Boolean(a.team) !== Boolean(b.team)) return false
      if (a.permission !== null && b.permission !== null && a.permission !== b.permission) return false
      return true
    }

    /** Apply one preset: model/effort, then team, then permission; records the usage sample. */
    async function applySetting(ctx, sessionId, setting) {
      const directory = ctx.modelDirectories.directoryFor(sessionId)
      const selection = { provider: setting.provider, model: setting.model }
      if (setting.effort) selection.reasoningEffort = setting.effort
      const result = await directory.select(selection)
      if (!result || !result.ok) throw new Error(result?.error?.message ?? 'select failed')
      if (setting.team !== null && setting.team !== undefined) {
        try { await ctx.remote.agentTeams.setEnabled(sessionId, setting.team) } catch { /* subagent or no team plugin */ }
      }
      if (setting.permission) {
        try { await ctx.remote.commands.execute(sessionId, `/permission ${setting.permission}`, []) } catch { /* permission owner absent */ }
      }
      const next = loadDb()
      recordUsage(next, { ...setting, team: setting.team ?? false, permission: setting.permission ?? null })
      saveDb(next)
      return next
    }

    /* ---------------------------------------------------------------- styles */

    const STYLE_ID = 'dsh-model-presets-style'
    const CSS = `
.mp-backdrop{position:fixed;inset:0;z-index:2147483000;background:transparent}
.mp-panel{position:fixed;z-index:2147483001;width:560px;max-height:min(70vh,620px);overflow:auto;
 background:var(--dsw-alias-bg-layer-2,#1e1f26);color:var(--dsw-alias-label-primary,#e8e8ee);
 border:1px solid var(--dsw-alias-border-l2,#33353f);border-radius:14px;
 box-shadow:0 24px 60px rgba(0,0,0,.28);padding:10px;font-family:inherit;font-size:13px;box-sizing:border-box}
.mp-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 6px 8px}
.mp-title{font-size:13px;font-weight:600}
.mp-hint{color:var(--dsw-alias-label-tertiary,#6f7180);font-size:11px}
.mp-section{display:flex;align-items:center;gap:8px;padding:8px 6px 4px;color:var(--dsw-alias-label-tertiary,#8f90a0);font-size:11px;letter-spacing:.04em}
.mp-section-line{flex:1;height:1px;background:var(--dsw-alias-border-l1,#2b2d36)}
.mp-row{display:flex;align-items:center;gap:8px;min-height:38px;padding:0 8px;border-radius:9px;cursor:pointer;
 border:1px solid transparent;margin-bottom:5px;color:inherit;
 background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ee) 5%,transparent)}
.mp-row:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ee) 9%,transparent)}
.mp-row.current{border-color:var(--dsw-alias-state-business-primary,#5fd1a6);background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#5fd1a6) 12%,transparent)}
.mp-row.busy{opacity:.55;pointer-events:none}
.mp-key{width:20px;height:20px;border-radius:6px;display:flex;align-items:center;justify-content:center;flex:none;
 font-size:11px;font-weight:600;color:var(--dsw-alias-state-warn-primary,#d79b2a);
 background:color-mix(in srgb,currentColor 14%,transparent);border:1px solid color-mix(in srgb,currentColor 40%,transparent)}
.mp-dot{width:8px;height:8px;border-radius:50%;flex:none;margin:0 6px}
.mp-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px}
.mp-chip{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;line-height:18px;padding:0 7px;border-radius:9px;flex:none;
 color:var(--dsw-alias-brand-text,#5b6cff);
 background:color-mix(in srgb,currentColor 12%,transparent);
 border:1px solid color-mix(in srgb,currentColor 34%,transparent)}

.mp-chip-ico{display:inline-flex;align-items:center;line-height:0}
.mp-chip-ico svg{width:11px;height:11px}
.mp-chip.team{color:var(--dsw-alias-state-business-primary,#2f9e6b)}
.mp-chip.perm{color:var(--dsw-alias-state-error-primary,#a855f7)}
.mp-spacer{flex:1}
.mp-count{color:var(--dsw-alias-label-secondary,#8f90a0);font-size:11px}
.mp-badge{font-size:10.5px;color:var(--dsw-alias-state-business-primary,#2f9e6b);border-radius:9px;padding:1px 8px;
 border:1px solid color-mix(in srgb,currentColor 45%,transparent);background:color-mix(in srgb,currentColor 12%,transparent)}
.mp-btn{font-size:11px;padding:3px 10px;border-radius:10px;cursor:pointer;
 border:1px solid var(--dsw-alias-border-l3,#454858);color:var(--dsw-alias-label-secondary,#cfd0da);
 background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ee) 6%,transparent)}
.mp-btn:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ee) 11%,transparent)}
.mp-btn.primary{border-color:var(--dsw-alias-brand-primary,#7c8cff);color:var(--dsw-alias-brand-text,#dfe3ff);
 background:color-mix(in srgb,var(--dsw-alias-brand-primary,#7c8cff) 18%,transparent)}
.mp-btn.ghost{border-color:transparent;background:transparent;color:var(--dsw-alias-label-tertiary,#9a9aa6)}
.mp-btn.ghost:hover{background:var(--dsw-alias-interactive-bg-hover,#262832);color:var(--dsw-alias-label-primary,#e8e8ee)}
.mp-edit{display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:9px;margin-bottom:5px;flex-wrap:wrap;
 border:1px solid var(--dsw-alias-border-selected,#7c8cff);
 background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ee) 4%,transparent)}
.mp-input{font:inherit;font-size:12px;padding:4px 8px;width:180px;outline:none;
 color:var(--dsw-alias-label-primary,#e8e8ee);
 background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ee) 7%,transparent);
 border:1px solid var(--dsw-alias-border-l3,#3f4a75);border-radius:7px}
.mp-input.letter{width:20px;height:20px;padding:0;text-align:center;font-size:11px;font-weight:700}
.mp-seg{display:flex;gap:3px;flex-wrap:wrap}
.mp-seg .mp-opt{display:inline-flex;align-items:center;gap:4px;font-size:11px;padding:3px 8px;border-radius:7px;cursor:pointer;
 color:var(--dsw-alias-label-tertiary,#8f90a0);
 background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ee) 5%,transparent);
 border:1px solid var(--dsw-alias-border-l2,#33353f)}
.mp-seg .mp-opt .mp-opt-ico{display:inline-flex;align-items:center;line-height:0}
.mp-seg .mp-opt .mp-opt-ico svg{width:12px;height:12px}
.mp-seg .mp-opt.on{color:var(--dsw-alias-state-warn-primary,#ffcf6b);border-color:color-mix(in srgb,currentColor 45%,transparent);
 background:color-mix(in srgb,currentColor 10%,transparent)}
.mp-toggle{display:flex;align-items:center;gap:6px;font-size:11px;cursor:pointer;user-select:none;
 color:var(--dsw-alias-label-tertiary,#9a9aa6)}
.mp-toggle .dot{width:30px;height:16px;border-radius:9px;position:relative;transition:background .15s;
 background:var(--dsw-alias-border-l3,#33353f)}
.mp-toggle .dot::after{content:'';position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;
 background:color-mix(in srgb,var(--dsw-alias-label-primary,#8f90a0) 55%,transparent);transition:left .15s}
.mp-toggle.on .dot{background:var(--dsw-alias-state-business-primary,#2f6f57)}
.mp-toggle.on .dot::after{left:16px;background:var(--dsw-alias-state-business-primary,#5fd1a6)}
.mp-error{color:var(--dsw-alias-state-error-primary,#ff8f8f);font-size:11px;padding:2px 8px 6px}
.mp-empty{color:var(--dsw-alias-label-tertiary,#6f7180);font-size:12px;padding:10px}
/* Only compact the composer containers hosting this plugin; leave other toolbars alone. */
div:has(> .mp-seat){gap:6px}
div:has(> div > .mp-seat){gap:4px}
.mp-seat{order:1;display:inline-flex;align-items:center;gap:4px;height:36px;vertical-align:middle}
.mp-icon-btn,.mp-letter-btn{position:relative;width:36px;height:36px;padding:0;border-radius:8px;cursor:pointer;
 border:1px solid var(--dsw-alias-border-l2,#3a3c47);background:transparent;color:var(--dsw-alias-label-tertiary,#9a9aa6);
 font:inherit}
.mp-icon-btn:hover,.mp-letter-btn:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ee) 9%,transparent);
 color:var(--dsw-alias-label-primary,#e8e8ee)}
.mp-icon-btn.on{color:var(--dsw-alias-state-warn-primary,#ffcf6b);border-color:color-mix(in srgb,currentColor 45%,transparent);
 background:color-mix(in srgb,currentColor 10%,transparent)}
.mp-letter-btn.on{color:var(--dsw-alias-state-warn-primary,#ffcf6b);border-color:color-mix(in srgb,currentColor 45%,transparent);
 background:color-mix(in srgb,currentColor 10%,transparent)}
.mp-letter-btn:disabled{opacity:.5;cursor:default}
.mp-letter-mark{position:absolute;top:3px;left:3px;font-size:11px;font-weight:700;line-height:1;letter-spacing:.02em}
.mp-bars{position:absolute;right:1px;bottom:2px;width:14px;height:12px}
.mp-bars-inline{width:12px;height:10px;flex:none}
.mp-team-ico{width:11px;height:10px;flex:none}
.mp-perm{position:absolute;left:1px;bottom:1px;width:14px;height:14px;display:flex;align-items:center;justify-content:center}
.mp-perm svg{width:14px;height:14px}
.mp-team-mark{position:absolute;right:2px;top:2px;width:11px;height:10px}
`

    function ensureStyle() {
      const existing = document.getElementById(STYLE_ID)
      if (existing) { existing.textContent = CSS; return }
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS
      document.head.appendChild(style)
    }

    /* ------------------------------------------------------------ components */

    function permissionLabel(t, value) {
      const known = {
        'read-only': 'permReadOnly',
        'workspace-write': 'permWorkspace',
        'danger-full-access': 'permFull',
        'auto': 'permAuto',
        'custom': 'permCustom',
      }
      return known[value] ? t(known[value]) : value
    }

    function Chip(props) {
      const { kind, title, text, icon, mode } = props
      return h('span', { className: `mp-chip ${kind ?? ''}`, title },
        mode !== 'text' && icon ? h('span', { className: 'mp-chip-ico' }, icon) : null,
        mode !== 'icon' ? h('span', null, text) : null)
    }

    function OptionChip(props) {
      const { on, onClick, title, icon, label, mode } = props
      return h('button', { className: `mp-opt${on ? ' on' : ''}`, title, onClick },
        mode !== 'text' && icon ? h('span', { className: 'mp-opt-ico' }, icon) : null,
        mode !== 'icon' ? h('span', null, label) : null)
    }

    function EditRow(props) {
      const { draft, setDraft, onCancel, onConfirm, effortOptions, permissionOptions, busy, t, mode } = props
      const set = patch => setDraft(current => ({ ...current, ...patch }))
      const efforts = effortOptions.length > 0 ? effortOptions : ['off']
      return h('div', { className: 'mp-edit' },
        h('input', {
          className: 'mp-input letter',
          value: draft.letter ?? '',
          maxLength: 1,
          title: t('letterTitle'),
          onChange: event => set({ letter: (event.target.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '') }),
        }),
        h('input', {
          className: 'mp-input',
          value: draft.name ?? '',
          placeholder: 'model@provider',
          onChange: event => set({ name: event.target.value }),
        }),
        h('div', { className: 'mp-seg' },
          efforts.map(effort => h(OptionChip, {
            key: effort,
            mode,
            on: draft.effort === effort,
            title: effort,
            icon: h(EffortBars, { level: effortLevel(effort, efforts), inline: true }),
            label: effort,
            onClick: () => set({ effort }),
          }))),
        h('div', {
          className: `mp-toggle${draft.team ? ' on' : ''}`,
          title: t('team'),
          onClick: () => set({ team: !draft.team }),
        },
        h('span', { className: 'dot' }),
        mode !== 'icon' ? h(TeamGlyph, { inline: true }) : null,
        mode !== 'icon' ? h('span', null, t('team')) : null),
        h('div', { className: 'mp-seg' },
          permissionOptions.map(option => h(OptionChip, {
            key: option.value,
            mode,
            on: draft.permission === option.value,
            title: option.description ?? option.name,
            icon: permissionIcon(option.value, 12),
            label: option.name ?? permissionLabel(t, option.value),
            onClick: () => set({ permission: option.value }),
          }))),
        h('span', { className: 'mp-spacer' }),
        h('button', { className: 'mp-btn ghost', disabled: busy, onClick: onCancel }, t('cancel')),
        h('button', { className: 'mp-btn primary', disabled: busy, onClick: onConfirm }, t('confirm')),
      )
    }

    function SettingRow(props) {
      const { row, editing, busy, onEdit, onPick, starred, providerNames, t, mode, levelOf, permissionName } = props
      if (editing) return h(EditRow, props)
      const setting = row.setting
      const isStar = row.section === 'star'
      const name = isStar && row.star?.name ? row.star.name : labelOf(setting, starred, providerNames)
      const dotColor = row.section === 'star'
        ? 'var(--dsw-alias-state-warn-primary,#ffcf6b)'
        : row.section === 'current'
          ? 'var(--dsw-alias-state-business-primary,#5fd1a6)'
          : row.section === 'recent'
            ? 'var(--dsw-alias-brand-primary,#8ab4ff)'
            : 'var(--dsw-alias-label-secondary,#c9a0ff)'
      return h('div', {
        className: `mp-row${row.section === 'current' ? ' current' : ''}${busy ? ' busy' : ''}`,
        onClick: () => onPick(setting),
        title: `${setting.provider} / ${setting.model}`,
      },
      isStar && row.star?.letter ? h('span', { className: 'mp-key' }, row.star.letter) : h('span', { className: 'mp-dot', style: { background: dotColor } }),
      h('span', { className: 'mp-name' }, name),
      setting.effort ? h(Chip, {
        mode,
        text: setting.effort,
        title: setting.effort,
        icon: h(EffortBars, { level: levelOf(setting), inline: true }),
      }) : null,
      setting.team ? h(Chip, { mode, text: t('team'), title: t('team'), kind: 'team', icon: h(TeamGlyph, { inline: true }) }) : null,
      setting.permission ? h(Chip, {
        mode,
        text: permissionName(setting.permission),
        title: permissionName(setting.permission),
        kind: 'perm',
        icon: permissionIcon(setting.permission, 12),
      }) : null,
      h('span', { className: 'mp-spacer' }),
      row.count ? h('span', { className: 'mp-count' }, `×${row.count}`) : null,
      row.section === 'current' ? h('span', { className: 'mp-badge' }, t('current')) : null,
      isStar
        ? h('button', { className: 'mp-btn ghost', onClick: event => { event.stopPropagation(); onEdit(row) } }, t('edit'))
        : h('button', { className: 'mp-btn', onClick: event => { event.stopPropagation(); onEdit(row) } }, t('star')))
    }

    /* ----------------------------------------------------------------- panel */

    function Panel(props) {
      const { ctx, sessionId, anchor } = props
      const t = translator(ctx)
      useUi()
      useLocaleTick(ctx)
      const [db, setDb] = React.useState(() => loadDb())
      const [directoryState, setDirectoryState] = React.useState(null)
      const [permissionOptions, setPermissionOptions] = React.useState([])
      const [catalogReady, setCatalogReady] = React.useState(false)
      const [editingKey, setEditingKey] = React.useState(null)
      const [draft, setDraft] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      const directoryRef = React.useRef(null)

      React.useEffect(() => {
        let disposed = false
        let unsubscribe = () => {}
        if (!sessionId) { setError(t('noSession')); return () => {} }
        try {
          const directory = ctx.modelDirectories.directoryFor(sessionId)
          directoryRef.current = directory
          setDirectoryState(directory.store.getSnapshot())
          const store = directory.store
          if (typeof store.subscribe === 'function') {
            unsubscribe = store.subscribe(() => { if (!disposed) setDirectoryState(store.getSnapshot()) })
          }
          directory.load().catch(() => {})
        } catch (cause) {
          setError(`${t('directoryError')}: ${cause instanceof Error ? cause.message : String(cause)}`)
        }
        return () => { disposed = true; unsubscribe() }
      }, [ctx, sessionId])

      React.useEffect(() => {
        let disposed = false
        ctx.remote.permissionPresets.catalog().then(result => {
          if (disposed) return
          if (result && result.ok !== false) {
            const value = result.ok === true ? result.value : result
            const options = value?.options ?? []
            setPermissionOptions(options.filter(option => option.value !== 'custom'))
          }
          setCatalogReady(true)
        }).catch(() => { if (!disposed) setCatalogReady(true) })
        return () => { disposed = true }
      }, [ctx])

      const groups = directoryState?.groups ?? []
      // Use exactly the same five-field snapshot as the toolbar. The directory's
      // raw current has reasoningEffort, not effort, and no team/permission fields.
      const [, refreshSetting] = React.useReducer(n => n + 1, 0)
      React.useEffect(() => {
        const disposers = []
        try {
          const projections = ctx.sessions.binding(sessionId)?.session?.projections
          for (const key of ['permissions', 'agentTeam']) {
            const face = projections?.faceOf(key)
            if (face?.subscribe) disposers.push(face.subscribe(refreshSetting))
          }
        } catch { /* unavailable projections */ }
        return () => disposers.forEach(dispose => dispose())
      }, [ctx, sessionId])
      const displayMode = db.settings?.displayMode ?? 'both'
      const setDisplayMode = mode => {
        const next = loadDb()
        next.settings = { ...next.settings, displayMode: mode }
        saveDb(next)
        setDb(next)
      }
      const current = readCurrentSetting(ctx, sessionId)
      const rows = buildRows(db, current, groups)

      const recordedRef = React.useRef('')
      React.useEffect(() => {
        if (!current) return
        const setting = resolveSetting(current, groups)
        const marker = keyOf(setting)
        if (recordedRef.current === marker) return
        recordedRef.current = marker
        const next = loadDb()
        recordUsage(next, setting)
        saveDb(next)
        setDb(next)
      }, [current])

      const modelOf = React.useCallback(setting => {
        const group = groups.find(item => item.id === setting.provider)
        return group?.models.find(model => model.id === setting.model)
      }, [groups])

      const effortOptions = React.useCallback(setting => {
        const model = modelOf(setting)
        return (model?.reasoning?.efforts ?? []).map(effort => effort.id)
      }, [modelOf])

      const apply = React.useCallback(async setting => {
        if (!sessionId) { setError(t('noSession')); return }
        setBusy(true)
        setError(null)
        try {
          const next = await applySetting(ctx, sessionId, setting)
          setDb(next)
          ui.open = false
          emit()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }, [ctx, sessionId, t])

      const startEdit = React.useCallback(row => {
        const setting = row.setting
        setEditingKey(row.key)
        setDraft({
          name: row.star?.name ?? labelOf(setting, db.starred, providerNames),
          letter: row.star?.letter ?? '',
          effort: setting.effort ?? defaultEffortOf(groups, setting) ?? null,
          team: setting.team ?? false,
          permission: setting.permission ?? (permissionOptions[0]?.value ?? null),
          baseStar: row.star ?? null,
        })
      }, [db.starred, permissionOptions])

      // Opening the panel edits the entry that matches the live setting. Wait for
      // the catalog so a star's effort is resolved before matching, and prefer the
      // starred row over the transient 「当前」 row when both are present.
      const autoEditedRef = React.useRef(false)
      const directoryReady = directoryState !== null && (directoryState.status === 'ready' || groups.length > 0)
      React.useEffect(() => {
        if (autoEditedRef.current || !catalogReady || !directoryReady || rows.length === 0) return
        autoEditedRef.current = true
        const live = resolveSetting(current, groups)
        if (!live) return
        const target = rows.find(row => row.section === 'star' && sameSetting(row.setting, live))
          ?? rows.find(row => sameSetting(row.setting, live))
        if (target) startEdit(target)
      }, [catalogReady, directoryReady, rows, current, groups, startEdit])

      const editingRow = React.useMemo(() => rows.find(row => row.key === editingKey) ?? null, [rows, editingKey])

      const confirmEdit = React.useCallback(() => {
        if (!editingRow) return
        const next = loadDb()
        const letter = draft.letter ? draft.letter.toUpperCase() : null
        if (letter) {
          for (const star of next.starred) if (star.letter === letter) star.letter = null
        }
        const setting = {
          provider: editingRow.setting.provider,
          model: editingRow.setting.model,
          effort: draft.effort ?? null,
          team: Boolean(draft.team),
          permission: draft.permission ?? null,
        }
        const existing = next.starred.find(star => star.id === draft.baseStar?.id)
        if (existing) {
          existing.key = setting
          existing.name = draft.name?.trim() || labelOf(setting, next.starred, providerNames)
          existing.letter = letter
        } else {
          next.starred.push({
            id: `p${Date.now().toString(36)}`,
            key: setting,
            name: draft.name?.trim() || labelOf(setting, next.starred, providerNames),
            letter,
            order: next.starred.length,
          })
        }
        next.starred.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        next.starred.forEach((star, index) => { star.order = index })
        saveDb(next)
        setDb(next)
        setEditingKey(null)
        setDraft(null)
      }, [draft, editingRow])

      const onKeyDown = React.useCallback(event => {
        if (event.key === 'Escape') { ui.open = false; emit(); return }
        if (event.metaKey || event.ctrlKey || event.altKey) return
        if (editingKey !== null) return
        const pressed = String(event.key || '').toUpperCase()
        if (!/^[A-Z0-9]$/.test(pressed)) return
        const star = db.starred.find(item => item.letter === pressed)
        if (!star) return
        event.preventDefault()
        event.stopPropagation()
        void apply(star.key)
      }, [db.starred, apply, editingKey])

      React.useEffect(() => {
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [onKeyDown])

      const style = anchor
        ? { left: `${Math.max(12, Math.min(anchor.left, window.innerWidth - 580))}px`, bottom: `${Math.max(12, window.innerHeight - anchor.top + 8)}px` }
        : { left: '50%', top: '20%', transform: 'translateX(-50%)' }

      const sectionTitle = row => {
        const index = rows.indexOf(row)
        if (row.section === 'star') return rows.findIndex(item => item.section === 'star') === index ? t('sectionStarred') : null
        if (row.section === 'current') return t('sectionCurrent')
        if (row.section === 'recent') return rows.findIndex(item => item.section === 'recent') === index ? t('sectionRecent') : null
        return rows.findIndex(item => item.section === 'frequent') === index ? t('sectionFrequent') : null
      }

      const children = []
      children.push(h('div', { className: 'mp-backdrop', onClick: () => { ui.open = false; emit() } }))
      children.push(h('div', { className: 'mp-panel', style, onMouseDown: event => event.stopPropagation() },
        h('div', { className: 'mp-head' },
          h('span', { className: 'mp-title' }, t('title')),
          h('span', { className: 'mp-hint' }, sessionId ? '' : t('noSession')),
          h('div', { className: 'mp-seg mp-mode', role: 'group', title: t('subtitle') },
            [['text', t('displayText')], ['icon', t('displayIcon')], ['both', t('displayBoth')]].map(([value, label]) =>
              h('button', {
                key: value,
                className: `mp-opt${displayMode === value ? ' on' : ''}`,
                onClick: () => setDisplayMode(value),
              }, label))),
        ),
        error ? h('div', { className: 'mp-error' }, error) : null,
        rows.length === 0 ? h('div', { className: 'mp-empty' }, t('empty')) : null,
        rows.map(row => h(React.Fragment, { key: row.key },
          sectionTitle(row) ? h('div', { className: 'mp-section' }, h('span', null, sectionTitle(row)), h('span', { className: 'mp-section-line' })) : null,
          h(SettingRow, {
            row, starred: db.starred, providerNames, busy, sessionId, ctx, t, mode: displayMode,
            levelOf: setting => effortLevel(setting.effort, effortOptions(setting)),
            permissionName: value => permissionOptions.find(option => option.value === value)?.name ?? permissionLabel(t, value),
            editing: row.key === editingKey && editingRow !== null,
            draft, setDraft,
            effortOptions: effortOptions(row.setting),
            permissionOptions,
            onPick: setting => void apply({ ...setting, team: setting.team ?? false, permission: setting.permission ?? null }),
            onEdit: startEdit,
            onCancel: () => { setEditingKey(null); setDraft(null) },
            onConfirm: confirmEdit,
          }))),
      ))
      return portal(children)
    }

    function portal(children) {
      if (ReactDOM && typeof ReactDOM.createPortal === 'function') {
        return ReactDOM.createPortal(children, document.body)
      }
      return h(React.Fragment, null, children)
    }

    /* ------------------------------------------------------------- trigger */

    /**
     * Three fixed rings that start at the lower-left corner and run inward.
     * `fraction` (0..1 of the model's effort ladder) decides how much of the
     * stroke is solid; the stroke fades just past that point, then stays faint.
     */
    const EFFORT_RANK = { off: 0, none: 0, disabled: 0, minimal: 1, low: 2, medium: 3, high: 4, xhigh: 5, max: 6 }

    /** Map an effort id onto the seven levels the three bars can show. */
    function effortLevel(effort, efforts) {
      if (!effort) return 0
      const known = EFFORT_RANK[String(effort).toLowerCase()]
      if (known !== undefined) return known
      const list = Array.isArray(efforts) ? efforts : []
      const index = list.indexOf(effort)
      if (index < 0) return 0
      const first = list[0] === 'off' ? 1 : 0
      const span = Math.max(1, list.length - first)
      return Math.max(0, Math.min(6, Math.round(((index + 1 - first) / span) * 6)))
    }

    /**
     * Three bars of equal width. Each bar is empty, half height, or full height,
     * so the six notches plus `off` cover the whole effort ladder.
     */
    function EffortBars(props) {
      const level = Math.max(0, Math.min(6, props.level ?? 0))
      return h('svg', { className: props.inline ? 'mp-bars-inline' : 'mp-bars', viewBox: '0 0 14 12', 'aria-hidden': true },
        [0, 1, 2].map(index => {
          const fill = Math.max(0, Math.min(2, level - index * 2))
          const x = 2 + index * 4
          return h('g', { key: index },
            h('rect', { x, y: 2, width: 2, height: 8, rx: 1, fill: 'currentColor', opacity: 0.18 }),
            fill > 0
              ? h('rect', { x, y: fill === 2 ? 2 : 6, width: 2, height: fill === 2 ? 8 : 4, rx: 1, fill: 'currentColor' })
              : null)
        }))
    }

    function permissionIcon(permission, size = 14) {
      const icons = {
        'read-only': primitives.PermissionIconReadOnlyRegular,
        'workspace-write': primitives.PermissionIconWorkspaceWriteRegular,
        'danger-full-access': primitives.PermissionIconFullAccessRegular,
        'full-access': primitives.PermissionIconFullAccessRegular,
        'auto': primitives.PermissionIconAutoReviewRegular,
      }
      const Icon = icons[permission]
      return Icon ? h(Icon, { size }) : null
    }

    function PermissionGlyph(props) {
      const icon = permissionIcon(props.permission, 14)
      return icon ? h('span', { className: 'mp-perm', 'aria-hidden': true }, icon) : null
    }

    function TeamGlyph(props) {
      return h('svg', { className: props.inline ? 'mp-team-ico' : 'mp-team-mark', viewBox: '0 0 16 14', 'aria-hidden': true },
        h('circle', { cx: 6, cy: 4, r: 2.2, fill: 'none', stroke: 'currentColor', strokeWidth: 1.2 }),
        h('path', { d: 'M1.5 12V10C1.5 7 10.5 7 10.5 10V12 M11 2A2.2 2.2 0 0 1 11 6 M12 8C14.5 8 14.5 10 14.5 12', fill: 'none', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function Trigger(props) {
      const ctx = props.ctx
      const t = translator(ctx)
      useUi()
      useLocaleTick(ctx)
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : undefined
      const starRef = React.useRef(null)
      const [anchor, setAnchor] = React.useState(null)
      const [db, setDb] = React.useState(() => loadDb())
      const [current, setCurrent] = React.useState(null)
      const [busy, setBusy] = React.useState(false)

      React.useEffect(() => { ensureStyle() }, [])

      // The panel writes starred; follow them without reopening.
      React.useEffect(() => {
        const refresh = () => setDb(loadDb())
        listeners.add(refresh)
        return () => { listeners.delete(refresh) }
      }, [])

      // Follow the live setting so the right button carries the selection.
      React.useEffect(() => {
        if (!sessionId) return () => {}
        const disposers = []
        const read = () => setCurrent(readCurrentSetting(ctx, sessionId))
        try {
          const projections = ctx.sessions.binding(sessionId)?.session?.projections
          if (projections) {
            for (const key of ['modelSelection', 'permissions', 'agentTeam']) {
              try {
                const face = projections.faceOf(key)
                if (face && typeof face.subscribe === 'function') disposers.push(face.subscribe(read))
              } catch { /* projection absent */ }
            }
          }
          const directory = ctx.modelDirectories.directoryFor(sessionId)
          if (directory?.store?.subscribe) disposers.push(directory.store.subscribe(read))
        } catch { /* session binding absent */ }
        read()
        const timer = window.setInterval(read, 2000)
        return () => {
          for (const dispose of disposers) { try { dispose() } catch { /* ignore */ } }
          window.clearInterval(timer)
        }
      }, [ctx, sessionId])

      const openPanel = React.useCallback(() => {
        const rect = starRef.current?.getBoundingClientRect()
        if (rect) setAnchor({ left: rect.left, top: rect.top })
        ui.open = !ui.open
        emit()
      }, [])

      React.useEffect(() => {
        if (!ui.open) return
        const rect = starRef.current?.getBoundingClientRect()
        if (rect) setAnchor({ left: rect.left, top: rect.top })
      }, [ui.tick])

      const triggerGroups = (() => {
        try { return ctx.modelDirectories.directoryFor(sessionId).store.getSnapshot().groups ?? [] } catch { return [] }
      })()
      const resolvedCurrent = resolveSetting(current, triggerGroups)
      const starred = [...db.starred].filter(star => star.letter).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      const matchedStar = db.starred.find(star => sameSetting(resolveSetting(star.key, triggerGroups), resolvedCurrent)) ?? null
      const activeStar = matchedStar && matchedStar.letter ? matchedStar : null
      // Exactly one control carries the selection: a lettered star's letter, else
      // the star (solid when the live setting matches an unlettered star).
      const starSolid = matchedStar !== null && activeStar === null
      const starSelected = activeStar === null

      const useStar = React.useCallback(async star => {
        if (!sessionId || busy) return
        setBusy(true)
        try {
          const next = await applySetting(ctx, sessionId, star.key)
          setDb(next)
        } catch (cause) {
          console.warn('[model-presets] apply failed', cause)
        } finally {
          setBusy(false)
        }
      }, [ctx, sessionId, busy])

      const effortsOf = (provider, model) => {
        try {
          const groups = ctx.modelDirectories.directoryFor(sessionId).store.getSnapshot().groups
          const target = groups.find(group => group.id === provider)?.models.find(item => item.id === model)
          return (target?.reasoning?.efforts ?? []).map(effort => effort.id)
        } catch { return [] }
      }
      const levelOf = (effort, efforts) => effortLevel(effort, efforts)
      return h(React.Fragment, null,
        h('span', { className: 'mp-seat' },
          h('button', {
            ref: starRef,
            type: 'button',
            className: `mp-icon-btn${starSelected ? ' on' : ''}`,
            onClick: openPanel,
            title: t('title'),
            'aria-haspopup': 'dialog',
          },
          h('span', { className: 'mp-letter-mark' }, starSolid ? '★' : '☆'),
          resolvedCurrent ? h(EffortBars, { level: levelOf(resolvedCurrent.effort, effortsOf(resolvedCurrent.provider, resolvedCurrent.model)) }) : null,
          current && current.team ? h(TeamGlyph) : null,
          current && current.permission ? h(PermissionGlyph, { permission: current.permission }) : null),
          starred.map(star => {
            const efforts = effortsOf(star.key.provider, star.key.model)
            return h('button', {
              key: star.id,
              type: 'button',
              className: `mp-letter-btn${activeStar && activeStar.id === star.id ? ' on' : ''}`,
              title: `${star.name || star.key.model} \u00b7 ${star.key.provider} \u00b7 ${star.key.effort ?? '-'}${star.key.team ? ' \u00b7 team' : ''}${star.key.permission ? ' \u00b7 ' + star.key.permission : ''}`,
              disabled: busy,
              onClick: event => {
                event.preventDefault(); event.stopPropagation();
                if (activeStar && activeStar.id === star.id) {
                  const rect = starRef.current?.getBoundingClientRect();
                  if (rect) setAnchor({ left: rect.left, top: rect.top });
                  ui.open = true; emit();
                } else void useStar(star)
              },
            },
            h('span', { className: 'mp-letter-mark' }, star.letter),
            h(EffortBars, { level: levelOf(resolveSetting(star.key, triggerGroups).effort, efforts) }),
            star.key.team ? h(TeamGlyph) : null,
            h(PermissionGlyph, { permission: star.key.permission }))
          }),
        ),
        ui.open ? h(Panel, { ctx, sessionId, anchor }) : null,
      )
    }

    /* --------------------------------------------------------------- plugin */

    // The Web shortcut allowlist rejects a single Control+letter; register a legal
    // rebindable default per runtime and honour Control+M through a raw listener.
    const DEFAULTS = {
      'desktop:macos': { code: 'KeyM', modifiers: ['control'] },
      'desktop:windows': { code: 'KeyM', modifiers: ['control'] },
      'desktop:linux': { code: 'KeyM', modifiers: ['control'] },
      'web:macos': { code: 'KeyM', modifiers: ['primary', 'shift'] },
      'web:windows': { code: 'KeyM', modifiers: ['primary', 'shift'] },
      // Web on Linux only admits Mod+/ Mod+Shift+, Mod+Shift+. — leave it unbound
      // instead of failing the whole registration.
    }

    return {
      inject: ['slots', 'locale', 'sessions', 'shortcuts', 'modelDirectories', 'remote', 'remote.session', 'remote.agentTeams', 'remote.commands', 'remote.permissionPresets'],
      apply(ctx) {
        ensureStyle()

        try {
          ctx.effect(() => ctx.locale.register(NS, DICTS), 'model-presets: locale')
        } catch (cause) {
          console.warn('[model-presets] locale register failed', cause)
        }

        try {
          ctx.effect(() => ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
            name: 'conversation.input.right',
            id: 'model-presets',
            order: 40,
            inject: sessionId => ({ ctx, sessionId }),
          }, Trigger)), 'model-presets: trigger')
        } catch (cause) {
          window.__dshModelPresets.slot = String(cause)
          console.error('[model-presets] slot register failed', cause)
        }

        try {
          ctx.effect(() => ctx.shortcuts.register({
            id: 'model-presets.open',
            label: () => {
              try { return ctx.locale.bind(NS)('title') } catch { return 'Model presets' }
            },
            aliases: ['model presets', 'presets'],
            defaults: DEFAULTS,
            regions: ['page', 'editable'],
            modals: [],
            resolve: () => ({
              status: 'handled',
              run: () => { ui.open = true; emit() },
            }),
          }), 'model-presets: shortcut')
          window.__dshModelPresets.shortcut = 'registered'
        } catch (cause) {
          window.__dshModelPresets.shortcut = String(cause)
          console.error('[model-presets] shortcut register failed', cause)
        }

        ctx.effect(() => {
          const onKeyDown = event => {
            if (event.isComposing) return
            if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
            if (event.code !== 'KeyM') return
            if (inTerminal(event.target)) return
            event.preventDefault()
            event.stopPropagation()
            togglePanel()
          }
          window.addEventListener('keydown', onKeyDown, true)
          return () => window.removeEventListener('keydown', onKeyDown, true)
        }, 'model-presets: control-m')
      },
    }
  },
})
