/**
 * dsh-session-search — browser half.
 *
 * One overlay panel searching every session log, opened from a sidebar action
 * or a keyboard command.
 *
 * Rules this file keeps: every colour is a `--dsw-alias-*` theme token, every
 * visible string goes through the Client locale service, markup is plain React
 * registered into `shell.overlay`, and everything the module adds (key
 * listeners, timers, in-flight requests, styles) is released on teardown.
 */
window.__ModuleLoader__.load({
  id: 'dsh-session-search',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Locale namespace of this bundle; must match the loader row id. */
    const NS = 'dsh-session-search'

    /** Route the host half mounts. */
    const API = '/api/dsh-session-search/call'

    /** Chinese copy, also the fallback when a key is missing. */
    const ZH = {
      'action.title': '搜索会话内容',
      'panel.title': '搜索会话内容',
      'panel.subtitle': '在全部会话的消息、工具调用与工具结果中检索',
      'panel.placeholder': '输入关键词，回车搜索…',
      'panel.close': '关闭',
      'panel.clear': '清空搜索',
      'panel.search': '搜索',
      'panel.retry': '重试',
      'panel.reindex': '重建索引',
      'panel.reindexing': '正在重建索引…',
      'panel.empty.prompt': '输入关键词开始搜索',
      'panel.empty.hint': '多个空格分隔的词语按出现顺序匹配，不区分大小写',
      'panel.recent.title': '最近会话',
      'panel.empty.noResults': '没有匹配的会话',
      'panel.empty.noResultsHint': '试试更短的关键词，或放宽内容类型',
      'panel.loading': '正在搜索…',
      'panel.loading.first': '首次搜索需要读取全部会话日志，正在建立索引…',
      'panel.error': '搜索失败：{message}',
      'panel.resultCount': '{n} 个会话匹配',
      'panel.resultCount.one': '1 个会话匹配',
      'panel.truncated': '仅显示前 {n} 个会话',
      'panel.matches': '{n} 处匹配',
      'panel.matches.one': '1 处匹配',
      'panel.stats': '已索引 {sessions} 个会话 / {documents} 条内容',
      'panel.open': '打开会话',
      'panel.openFailed': '无法打开该会话：{message}',
      'panel.hideSubagents': '隐藏子代理',
      'panel.hoverSelect': '悬停选中',
      'panel.hoverSelect.hint': '开启后，鼠标划过左侧会话即切换右侧内容；关闭时需点击选中',
      'panel.hiddenCount': '{n} 个子代理已隐藏',
      'panel.failedCount': '{n} 个会话无法索引',
      'panel.expand': '展开命中',
      'panel.collapse': '收起命中',
      'panel.loadMore': '加载更多命中（已显示 {shown}/{total}）',
      'panel.shownOf': '已显示 {shown}/{total} 处命中',
      'panel.openUnavailable': '当前界面不支持跳转',
      'panel.jumpTo': '打开会话并查找',
      'panel.jumpToHint': '打开会话并在已加载内容中查找关键词，无法保证定位到这条历史片段',
      'panel.copyHit': '复制',
      'panel.copied': '已复制到剪贴板',
      'panel.copyFailed': '复制失败，请手动选择文本',
      'panel.scope.label': '范围',
      'panel.scope.global': '全局',
      'panel.scope.session': '当前会话',
      'panel.noCurrentSession': '当前没有打开的会话',
      'finder.title': '页内查找',
      'finder.open': '页内查找',
      'finder.count': '第 {index} / {total} 处',
      'finder.none': '无命中',
      'finder.prev': '上一个命中',
      'finder.next': '下一个命中',
      'finder.close': '关闭查找',
      'finder.capped': '（已截断）',
      'finder.origin.first': '从第一处开始',
      'finder.origin.nearest': '从离当前视线最近处开始',
      'finder.origin.toggle': '切换查找起点',
      'finder.matchCase': '区分大小写',
      'finder.wholeWord': '全词匹配',
      'finder.on': '开',
      'finder.off': '关',
      'panel.failed.title': '搜索面板渲染失败',
      'panel.failed.hint': '刷新页面后重试；若问题持续，请在控制台查看具体错误。',
      'panel.hint.keys': '↑↓ 选择 · Enter 打开 · Esc 关闭',
      'panel.openHint': '单击结果行打开会话；点行内的「N 处匹配」就地展开命中',
      'panel.untitled': '未命名会话',
      'panel.subagent': '子代理',
      'panel.live': '运行中',
      'panel.hits.aria': '命中片段',
      'panel.results.aria': '搜索结果',
      'panel.searching.session': '正在检索会话…',
      'panel.noSessionMatches': '该会话内没有更多命中',
      'type.user/message': '提问',
      'type.assistant/message': '回答',
      'type.tool/call': '工具调用',
      'type.tool/result': '工具结果',
      'time.now': '刚刚',
    }

    /** English copy for the same namespace. */
    const EN = {
      'action.title': 'Search sessions',
      'panel.title': 'Search sessions',
      'panel.subtitle': 'Search messages, tool calls and tool results across every session',
      'panel.placeholder': 'Type a phrase and press Enter…',
      'panel.close': 'Close',
      'panel.clear': 'Clear search',
      'panel.search': 'Search',
      'panel.retry': 'Retry',
      'panel.reindex': 'Rebuild index',
      'panel.reindexing': 'Rebuilding index…',
      'panel.empty.prompt': 'Type a phrase to start searching',
      'panel.empty.hint': 'Space-separated words match in order, case-insensitively',
      'panel.empty.noResults': 'No matching session',
      'panel.empty.noResultsHint': 'Try a shorter phrase, or widen the content type',
      'panel.loading': 'Searching…',
      'panel.loading.first': 'Reading every session log once to build the index…',
      'panel.error': 'Search failed: {message}',
      'panel.resultCount': '{n} matching sessions',
      'panel.resultCount.one': '1 matching session',
      'panel.truncated': 'Showing the first {n} sessions',
      'panel.matches': '{n} matches',
      'panel.matches.one': '1 match',
      'panel.stats': '{sessions} sessions indexed / {documents} entries',
      'panel.open': 'Open session',
      'panel.openFailed': 'Cannot open that session: {message}',
      'panel.hideSubagents': 'Hide subagents',
      'panel.hoverSelect': 'Select on hover',
      'panel.hoverSelect.hint': 'When on, moving the pointer over a session switches the matches shown; when off, a click selects.',
      'panel.hiddenCount': '{n} subagent sessions hidden',
      'panel.failedCount': '{n} sessions could not be indexed',
      'panel.expand': 'Show matches',
      'panel.collapse': 'Hide matches',
      'panel.loadMore': 'Load more matches ({shown}/{total} shown)',
      'panel.shownOf': '{shown} of {total} matches shown',
      'panel.openUnavailable': 'this view cannot open sessions',
      'panel.jumpTo': 'Open session and find',
      'panel.jumpToHint': 'Open the session and search loaded content; this may not reach this historical match',
      'panel.copyHit': 'Copy',
      'panel.copied': 'Copied to the clipboard',
      'panel.copyFailed': 'Copy failed; select the text manually',
      'panel.scope.label': 'Scope',
      'panel.scope.global': 'All sessions',
      'panel.scope.session': 'This session',
      'panel.noCurrentSession': 'No session is open',
      'finder.title': 'Find on this page',
      'finder.open': 'Find on page',
      'finder.count': '{index} of {total}',
      'finder.none': 'No matches',
      'finder.prev': 'Previous match',
      'finder.next': 'Next match',
      'finder.close': 'Close finder',
      'finder.capped': '(truncated)',
      'finder.origin.first': 'Start at the first match',
      'finder.origin.nearest': 'Start at the match nearest the viewport',
      'finder.origin.toggle': 'Change the search origin',
      'finder.matchCase': 'Match case',
      'finder.wholeWord': 'Match whole word',
      'finder.on': 'on',
      'finder.off': 'off',
      'panel.failed.title': 'The search panel failed to render',
      'panel.failed.hint': 'Reload the page and try again; if it persists, check the console for the cause.',
      'panel.hint.keys': '↑↓ select · Enter open · Esc close',
      'panel.untitled': 'Untitled session',
      'panel.subagent': 'Subagent',
      'panel.live': 'Running',
      'panel.hits.aria': 'Matches',
      'panel.results.aria': 'Search results',
      'panel.searching.session': 'Reading this session…',
      'panel.noSessionMatches': 'No further match in this session',
      'panel.openHint': 'Click a row to open its session; use the match count inside the row to read matches in place',
      'panel.recent.title': 'Recent sessions',
      'type.user/message': 'Prompt',
      'type.assistant/message': 'Answer',
      'type.tool/call': 'Tool call',
      'type.tool/result': 'Tool result',
      'time.now': 'now',
    }

    /** Active locale lookup; replaced by the locale binding inside apply(). */
    let lookup = (key) => ZH[key]

    /**
     * Translate one key and interpolate its `{name}` parameters.
     * @param {string} key dictionary key.
     * @param {Record<string, unknown>} [params] template values.
     * @returns {string} display text.
     */
    function t(key, params) {
      let template
      try {
        template = lookup(key)
      } catch {
        template = undefined
      }
      if (typeof template !== 'string' || template === '' || template === key) {
        template = ZH[key] ?? EN[key] ?? key
      }
      if (params === undefined) return template
      return template.replace(/\{(\w+)\}/gu, (whole, name) => (
        name in params ? String(params[name]) : whole
      ))
    }

    // ---------------------------------------------------------------- styles

    const STYLE_SHEET = `
.ss-root{position:fixed;z-index:2147483000;inset:0;display:flex;align-items:flex-start;justify-content:center;padding:max(24px,8vh) 16px 16px;box-sizing:border-box;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.24));pointer-events:auto;animation:ss-fade .12s ease-out}
@keyframes ss-fade{from{opacity:0}to{opacity:1}}
.ss-panel{display:flex;flex-direction:column;width:min(760px,100%);max-height:78vh;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-panel,14px);box-shadow:var(--dsw-elevation-prominent,0 18px 48px rgba(0,0,0,.28));overflow:hidden;font-size:14px;line-height:20px}
.ss-header{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none}
.ss-heading{display:flex;flex-direction:column;min-width:0;flex:1}
.ss-title{font-size:14px;font-weight:600;line-height:20px;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ss-subtitle{font-size:12px;line-height:16px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ss-iconbutton{display:inline-flex;align-items:center;justify-content:center;gap:6px;width:28px;height:28px;flex:none;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:0;font-family:inherit;font-size:12px}
.ss-iconbutton:hover{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2));color:var(--dsw-alias-label-primary)}
.ss-iconbutton:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.ss-searchrow{display:flex;align-items:center;gap:8px;padding:10px 14px;flex:none}
.ss-inputwrap{display:flex;align-items:center;gap:8px;flex:1;min-width:0;height:36px;padding:0 10px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary)}
.ss-inputwrap:focus-within{border-color:var(--dsw-alias-brand-primary)}
.ss-input{flex:1;min-width:0;height:100%;border:none;outline:none;background:transparent;color:var(--dsw-alias-label-primary);font-size:14px;line-height:20px;font-family:inherit}
.ss-input::placeholder{color:var(--dsw-alias-label-secondary);opacity:.8}
.ss-button{flex:none;height:32px;padding:0 14px;border-radius:9px;border:1px solid var(--dsw-alias-brand-primary);background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);font-family:inherit;font-size:13px;line-height:18px;cursor:pointer}
.ss-button:disabled{opacity:.45;cursor:default}
.ss-clearbutton{width:20px;height:20px}
.ss-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.ss-filterrow{display:flex;align-items:center;gap:8px;padding:0 14px 10px;flex-wrap:wrap;flex:none;border-bottom:1px solid var(--dsw-alias-border-l1)}
.ss-chip{border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);border-radius:999px;padding:2px 10px;font-size:12px;line-height:18px;cursor:pointer;font-family:inherit}
.ss-chip:hover{color:var(--dsw-alias-label-primary)}
.ss-chip[aria-pressed="true"]{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);background:color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent)}
.ss-chip:disabled{opacity:.45;cursor:default}
.ss-chip:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.ss-spacer{flex:1}
.ss-filterLabel{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);margin-right:2px}
.ss-switch{display:inline-flex;align-items:center;gap:6px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);cursor:pointer;user-select:none}
.ss-switch input{margin:0;accent-color:var(--dsw-alias-brand-primary);cursor:pointer}
.ss-switch:hover{color:var(--dsw-alias-label-primary)}
.ss-meta{font-size:12px;line-height:16px;color:var(--dsw-alias-label-secondary);padding:8px 14px 0;flex:none}
.ss-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:6px 0 8px}
/* Two columns: the sessions on the left, the selected session's matches on the
   right. The body itself never scrolls; each column owns its own scroll area. */
.ss-body.ss-columns{display:flex;overflow:hidden;padding:0}
.ss-sessions{flex:0 0 42%;min-width:0;max-width:42%;overflow-y:auto;overscroll-behavior:contain;padding:6px 0 8px;border-right:1px solid var(--dsw-alias-border-l1)}
.ss-hitscolumn{flex:1;min-width:0;display:flex;flex-direction:column;overflow:hidden}
.ss-hitsheader{display:flex;align-items:center;gap:8px;padding:8px 14px;font-size:12px;line-height:16px;color:var(--dsw-alias-label-secondary);border-bottom:1px solid var(--dsw-alias-border-l1);flex:none}
.ss-hitscount{color:var(--dsw-alias-label-primary);font-weight:600}
.ss-hitscroll{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:6px 10px 8px}
.ss-hitsmore{padding:8px 14px 10px;flex:none}
.ss-hit{display:flex;align-items:flex-start;gap:6px;border-radius:8px;border:1px solid transparent}
.ss-hit:hover{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l1)}
.ss-hit.ss-hitActive{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent);border-color:var(--dsw-alias-brand-primary)}
.ss-hitbutton{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;padding:7px 8px;border:none;border-radius:8px;background:transparent;color:inherit;font-family:inherit;font-size:13px;line-height:19px;text-align:left;cursor:pointer;user-select:text;-webkit-user-select:text}
.ss-hittext,.ss-hithead{user-select:text;-webkit-user-select:text}
.ss-hitbutton:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.ss-hitcopy{flex:none;align-self:center;margin-right:6px;padding:2px 6px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:11px;line-height:16px;cursor:pointer;opacity:0;transition:opacity .1s ease-out}
.ss-hit:hover .ss-hitcopy,.ss-hitcopy:focus-visible{opacity:1}
.ss-hitcopy:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
/* A short outline marks the Turn a result jumped to; a scroll alone does not say
   which row was meant, especially after history pages were loaded on the way. */
.ss-turnLanding{outline:2px solid var(--dsw-alias-state-business-primary,#4176e6);outline-offset:2px;border-radius:6px;animation:ss-turnLanding 1.6s ease-out}
@keyframes ss-turnLanding{0%,55%{outline-color:var(--dsw-alias-state-business-primary,#4176e6)}100%{outline-color:transparent}}
@media (max-width:720px){
  .ss-body.ss-columns{flex-direction:column}
  .ss-sessions{flex:0 0 auto;max-width:100%;max-height:42%;border-right:none;border-bottom:1px solid var(--dsw-alias-border-l1)}
  .ss-hitcopy{opacity:1}
}
.ss-row{display:flex;flex-direction:column;gap:3px;width:100%;box-sizing:border-box;text-align:left;padding:8px 14px;border:none;background:transparent;color:inherit;cursor:pointer;font-family:inherit;font-size:14px;border-left:2px solid transparent}
.ss-row:hover,.ss-row.ss-selected{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2))}
.ss-row.ss-selected{border-left-color:var(--dsw-alias-brand-primary)}
.ss-row:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.ss-rowtop{display:flex;align-items:center;gap:8px;min-width:0}
.ss-rowtitle{font-weight:600;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1}
/* Match-count toggle: always visible, because on a touch screen a hover-only
   control is no control at all. */
.ss-expand{flex:none;display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:11px;line-height:16px;cursor:pointer;white-space:nowrap}
.ss-expand:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.ss-expand[aria-expanded="true"]{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);background:color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent)}
.ss-expand:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.ss-badge{flex:none;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l1);border-radius:6px;padding:0 6px}
.ss-badge.ss-live{color:var(--dsw-alias-state-success-primary);border-color:currentColor}
.ss-rowmeta{display:flex;align-items:center;gap:8px;font-size:12px;line-height:16px;color:var(--dsw-alias-label-secondary);min-width:0}
.ss-path{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1}
.ss-snippet{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
/* Highlights carry their own opaque fill and contrast-picked text colour, so a
   match reads the same over any surface and in both themes. The plain em is a
   normal match; em.ss-hitCurrent is the one the finder is standing on. */
.ss-snippet em,.ss-hittext em{font-style:normal;font-weight:700;color:var(--dsw-alias-label-on-color,#fff);background:var(--dsw-alias-state-warn-primary);border-radius:3px;padding:0 3px;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.ss-snippet em.ss-hitCurrent,.ss-hittext em.ss-hitCurrent{background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-on-color,#fff);box-shadow:0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, transparent)}
.ss-visuallyhidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
/* One row inside the sidebar's More menu. Sized and coloured to match the menu's
   own rows so a plugin entry does not stand out as foreign. */
.ss-menuRow{display:flex;align-items:center;gap:8px;width:100%;min-height:32px;padding:6px 10px;box-sizing:border-box;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;font-family:inherit;font-size:13px;line-height:18px;text-align:left}
.ss-menuRow:hover,.ss-menuRow:focus-visible{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2))}
.ss-menuRow:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.ss-menuRow[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2))}
.ss-menuIcon{flex:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;color:var(--dsw-alias-label-secondary)}
.ss-menuLabel{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ss-menuKbd{flex:none;font-family:inherit;font-size:10px;line-height:14px;color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l1);border-radius:4px;padding:0 4px}
@media (max-width:640px){.ss-menuKbd{display:none}}
.ss-hits{display:flex;flex-direction:column;gap:8px;padding:6px 0 2px 10px;border-left:1px solid var(--dsw-alias-border-l1)}
.ss-hitsLabel{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);text-transform:none}
.ss-hit{display:flex;flex-direction:column;gap:3px;padding:6px 8px;border-radius:8px;border:1px solid transparent}
.ss-hit:hover{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l1)}
.ss-hit.ss-hitActive{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent);border-color:var(--dsw-alias-brand-primary)}
.ss-hithead{display:flex;align-items:center;gap:6px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}
.ss-hitindex{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:16px;padding:0 4px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:10px;line-height:16px}
.ss-hittext{font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.ss-hitactions{display:flex;align-items:center;gap:12px;margin-top:1px}
.ss-state{padding:30px 18px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}
.ss-stateTitle{color:var(--dsw-alias-label-primary);font-weight:600;margin-bottom:4px}
.ss-recent{padding:8px 14px 4px}
.ss-recentTitle{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);margin-bottom:6px}
.ss-recentRow{display:flex;align-items:center;gap:8px;width:100%;text-align:left;padding:6px 8px;border:none;border-radius:8px;background:transparent;color:inherit;cursor:pointer;font-family:inherit;font-size:13px;line-height:18px}
.ss-recentRow:hover{background:var(--dsw-alias-bg-layer-2)}
.ss-recentRow:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.ss-recentName{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1}
.ss-recentMeta{flex:none;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}
.ss-error{color:var(--dsw-alias-state-error-primary)}
.ss-failedDetail{margin-top:8px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.ss-footer{display:flex;align-items:center;gap:10px;padding:8px 14px;border-top:1px solid var(--dsw-alias-border-l1);font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);flex:none}
.ss-link{background:none;border:none;padding:0;color:var(--dsw-alias-brand-primary);cursor:pointer;font-family:inherit;font-size:11px}
.ss-link:disabled{color:var(--dsw-alias-label-secondary);cursor:default}
.ss-link:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
@media (max-width:640px){.ss-root{padding:max(16px,4vh) 8px 8px}.ss-panel{max-height:88vh}}
@media (prefers-reduced-motion:reduce){.ss-root{animation:none}}
/* The header and composer provide allocated space for the entry and find bar. */
.ss-findEntry{display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.ss-findEntry:hover,.ss-findEntry[aria-expanded="true"]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.ss-findEntry:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.ss-findDock{display:flex;justify-content:flex-end;width:100%;min-width:0;box-sizing:border-box}
.ss-finder{display:flex;align-items:center;gap:8px;max-width:100%;min-width:0;box-sizing:border-box;padding:6px;border-radius:8px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px}
.ss-finderField{display:flex;align-items:center;gap:6px;min-width:0;height:26px;padding:0 8px;border-radius:4px;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}
.ss-finderField:focus-within{border-color:var(--dsw-alias-brand-primary)}
.ss-finderIcon{flex:none}
.ss-finderInput{width:150px;height:100%;border:none;outline:none;background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;line-height:18px;padding:0}
.ss-finderInput::placeholder{color:var(--dsw-alias-label-secondary);opacity:.8}
.ss-finderCount{font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--dsw-alias-label-secondary);padding:0 2px}
.ss-finderCapped{color:var(--dsw-alias-state-warn-primary);white-space:nowrap}
.ss-finderActions{display:flex;align-items:center;gap:1px}
.ss-finderButton{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;flex:none;border:none;border-radius:4px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:0}
.ss-finderButton:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2));color:var(--dsw-alias-label-primary)}
.ss-finderButton:disabled{opacity:.4;cursor:default}
.ss-finderButton:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.ss-finderToggle{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;flex:none;padding:0;border:none;border-radius:4px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.ss-finderToggle:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.ss-finderToggle[aria-pressed="true"]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary)}
.ss-finderToggle:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.ss-finderToggleText{font-size:11px;line-height:14px;font-variant-numeric:tabular-nums;letter-spacing:-.2px}
@media (max-width:640px){.ss-finder{width:100%;justify-content:space-between}.ss-finderField{flex:1}.ss-finderInput{width:100%;min-width:0}}
/* The ::highlight() rules cannot live here: those pseudo-elements ignore var(),
   so the colours are resolved from the theme at paint time and injected as
   literals by ensureHighlightStyles(). */
`

    // ----------------------------------------------------------- panel state

    /** Cordis context captured by apply(), for services used inside views. */
    const contextRef = { current: null }

    const openListeners = []
    let open = false
    let openRevision = 0

    /**
     * Subscribe to the panel's open flag.
     * @param {() => void} onChange invalidation callback.
     * @returns {() => void} unsubscribe.
     */
    function subscribeOpen(onChange) {
      openListeners.push(onChange)
      return () => {
        const index = openListeners.indexOf(onChange)
        if (index >= 0) openListeners.splice(index, 1)
      }
    }

    /** Read the panel's open flag. */
    function readOpen() {
      return open
    }

    /**
     * Open or close the panel.
     * @param {boolean} next requested state.
     */
    function setOpen(next) {
      const value = next === true
      if (value === open) return
      open = value
      openRevision += 1
      for (const listener of openListeners.slice()) listener()
    }

    // The header entry, composer dock and overlay controller are separate slot
    // trees. Publish the find bar's view through one shared, stable snapshot.
    const finderViewListeners = new Set()
    const finderRequestListeners = new Set()
    let finderView = null

    /** Where the finder remembers its search origin across reloads. */
    const ORIGIN_STORAGE_KEY = 'dsh-session-search:finder-origin'

    /**
     * Read the remembered search origin.
     *
     * This is a personal display preference, so it lives in the browser rather than
     * in the profile: the profile is shared by every client and would make one
     * browser's choice change another's. Storage can be unavailable (private mode,
     * blocked cookies), and then the default simply applies.
     * @returns {'first'|'nearest'} the remembered origin.
     */
    function readOriginMode() {
      try {
        return localStorage.getItem(ORIGIN_STORAGE_KEY) === 'nearest' ? 'nearest' : 'first'
      } catch {
        return 'first'
      }
    }

    /**
     * Remember the search origin.
     * @param {'first'|'nearest'} mode the origin to store.
     */
    function writeOriginMode(mode) {
      try {
        localStorage.setItem(ORIGIN_STORAGE_KEY, mode)
      } catch {
        // A read-only or full storage area must not break the finder.
      }
    }

    /** Where the finder remembers its matching switches. */
    const OPTIONS_STORAGE_KEY = 'dsh-session-search:finder-options'

    /**
     * Read the remembered matching switches.
     *
     * `matchCase` and `wholeWord` change which text counts, so someone who reads a
     * case-sensitive log wants that to stick across reloads too.
     * @returns {{matchCase: boolean, wholeWord: boolean}} the remembered switches.
     */
    function readFinderOptions() {
      try {
        const raw = localStorage.getItem(OPTIONS_STORAGE_KEY)
        if (raw === null) return { matchCase: false, wholeWord: false }
        const parsed = JSON.parse(raw)
        return {
          matchCase: parsed?.matchCase === true,
          wholeWord: parsed?.wholeWord === true,
        }
      } catch {
        return { matchCase: false, wholeWord: false }
      }
    }

    /**
     * Remember the matching switches.
     * @param {{matchCase?: boolean, wholeWord?: boolean}} options switch values.
     */
    function writeFinderOptions(options) {
      try {
        localStorage.setItem(OPTIONS_STORAGE_KEY, JSON.stringify({
          matchCase: options.matchCase === true,
          wholeWord: options.wholeWord === true,
        }))
      } catch {
        // Storage may be unavailable; the switches still work for this session.
      }
    }

    /** Where the panel remembers whether hovering a session selects it. */
    const HOVER_SELECT_STORAGE_KEY = 'dsh-session-search:hover-select'

    /**
     * Read whether moving the pointer over a session selects it.
     *
     * Off by default: following the pointer swapped the whole right column while
     * the reader was only passing through the list, so the panel appeared to jump
     * under the cursor. Readers who preferred the follow-the-pointer behaviour can
     * turn it back on and it stays on.
     * @returns {boolean} true when hovering selects.
     */
    function readHoverSelect() {
      try {
        return localStorage.getItem(HOVER_SELECT_STORAGE_KEY) === 'on'
      } catch {
        return false
      }
    }

    /**
     * Remember the hover-select preference.
     * @param {boolean} enabled whether hovering selects.
     */
    function writeHoverSelect(enabled) {
      try {
        localStorage.setItem(HOVER_SELECT_STORAGE_KEY, enabled === true ? 'on' : 'off')
      } catch {
        // A read-only storage area must not break the panel.
      }
    }

    function subscribeFinderView(listener) {
      finderViewListeners.add(listener)
      return () => finderViewListeners.delete(listener)
    }

    function readFinderView() {
      return finderView
    }

    function publishFinderView(view) {
      if (finderView === view) return
      finderView = view
      for (const listener of finderViewListeners) listener()
    }

    function subscribeFinderRequest(listener) {
      finderRequestListeners.add(listener)
      return () => finderRequestListeners.delete(listener)
    }

    function requestFinder(sessionId, opener) {
      for (const listener of finderRequestListeners) listener(sessionId, opener)
    }

    /**
     * Call the host dispatcher.
     * @param {string} method dispatcher method.
     * @param {object} params method params.
     * @param {AbortSignal} [signal] cancellation.
     * @returns {Promise<any>} reply payload.
     */
    async function call(method, params, signal) {
      const response = await fetch(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ method, params: params ?? {} }),
        ...(signal === undefined ? {} : { signal }),
      })
      let body
      try {
        body = await response.json()
      } catch {
        throw new Error(`HTTP ${response.status}`)
      }
      if (body === null || typeof body !== 'object' || body.ok !== true) {
        const error = new Error(
          body !== null && typeof body === 'object' && typeof body.error === 'string'
            ? body.error
            : `HTTP ${response.status}`,
        )
        error.code = body !== null && typeof body === 'object' ? body.code : 'internal'
        throw error
      }
      return body
    }

    // ------------------------------------------------------------- utilities

    /**
     * Format one epoch-ms instant for a compact row stamp.
     * @param {unknown} value epoch milliseconds.
     * @returns {string} display text.
     */
    function formatTime(value) {
      const time = Number(value)
      if (!Number.isFinite(time) || time <= 0) return ''
      const date = new Date(time)
      const now = new Date()
      const delta = Date.now() - time
      if (delta >= 0 && delta < 60_000) return t('time.now')
      const pad = (part) => String(part).padStart(2, '0')
      if (date.toDateString() === now.toDateString()) {
        return `${pad(date.getHours())}:${pad(date.getMinutes())}`
      }
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    }

    /**
     * Cover a path with its last two segments, for a compact row caption.
     * @param {unknown} path absolute directory path.
     * @returns {string} short display path.
     */
    function shortPath(path) {
      if (typeof path !== 'string' || path === '') return ''
      const parts = path.split(/[\\/]+/u).filter(Boolean)
      if (parts.length <= 2) return path
      return `…/${parts.slice(-2).join('/')}`
    }

    /**
     * Copy one snippet to the clipboard.
     *
     * The panel keeps the phrase in front of the reader either way: clipboard
     * access can be refused (an insecure origin, a denied permission), and a
     * silently failing copy would be worse than none.
     * @param {string} text text to copy.
     * @returns {Promise<boolean>} whether the copy succeeded.
     */
    async function copyText(text) {
      const value = String(text ?? '')
      if (value === '') return false
      try {
        if (navigator.clipboard !== undefined && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(value)
          return true
        }
      } catch {
        // Fall through to the legacy path.
      }
      try {
        const area = document.createElement('textarea')
        area.value = value
        area.setAttribute('readonly', '')
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(area)
        return ok === true
      } catch {
        return false
      }
    }

    /**
     * Paint the finder's matches with the CSS Custom Highlight API.
     *
     * `CSS.highlights` styles ranges without inserting elements, which is the one
     * approach that is safe over React-rendered content: no text node is split,
     * nothing is re-parented, and the framework's reconciliation never sees the
     * finder at all. The greeting-highlight registry name is namespaced so it
     * cannot collide with another plugin's highlight.
     * @param {Range[]} ranges all matches, in document order.
     * @param {number} current index of the match the reader stands on, or -1.
     */
    function paintHighlights(ranges, current) {
      // Style injection is wrapped separately: a failure there must never make
      // the paint path fall back to the overlay, because the overlay cannot be
      // positioned reliably inside a virtualised scroller.
      try {
        ensureHighlightStyles()
      } catch (error) {
        warnOnce('highlight styles', error)
      }
      // Primary path: CSS Custom Highlight API. It never mutates the DOM, so it
      // is safe over React-rendered content.
      const failure = registerHighlights(ranges, current)
      if (failure === null) return
      warnOnce('highlight registry', failure)
      paintOverlay(ranges, current)
    }

    /**
     * Register the ranges in the CSS highlight registry.
     * @param {Range[]} ranges matches in document order.
     * @param {number} current index to emphasise, or -1.
     * @returns {Error|null} the failure, or null when the registry took them.
     */
    function registerHighlights(ranges, current) {
      if (typeof CSS === 'undefined' || CSS.highlights === undefined || typeof Highlight !== 'function') {
        return new Error('CSS Custom Highlight API is unavailable')
      }
      try {
        const others = ranges.filter((_range, index) => index !== current)
        if (current >= 0 && ranges[current] !== undefined) {
          CSS.highlights.set(HIGHLIGHT_CURRENT, new Highlight(ranges[current]))
        } else {
          CSS.highlights.delete(HIGHLIGHT_CURRENT)
        }
        if (others.length > 0) CSS.highlights.set(HIGHLIGHT_ALL, new Highlight(...others))
        else CSS.highlights.delete(HIGHLIGHT_ALL)
        return null
      } catch (error) {
        return error instanceof Error ? error : new Error(String(error))
      }
    }

    /** Diagnostics already reported, so a per-frame failure logs once. */
    const warned = new Set()

    /**
     * Report one repeated failure a single time.
     * @param {string} topic what failed.
     * @param {unknown} error the cause.
     */
    function warnOnce(topic, error) {
      if (warned.has(topic)) return
      warned.add(topic)
      try {
        console.warn(`[dsh-session-search] ${topic} failed`, error)
      } catch {
        // Logging must never break painting.
      }
    }

    /**
     * Whether the CSS Custom Highlight API is actually usable here.
     *
     * A feature test is not enough on its own: the object must also accept a
     * registry write, because a partially implemented `CSS.highlights` would
     * otherwise swallow every paint silently.
     * @returns {boolean} true when highlights can be registered.
     */
    /**
     * Draw the matches as a transparent overlay, without touching the text.
     *
     * This is the fallback for a browser (or a locked-down embedder) without the
     * Highlight API. It positions one absolutely-placed box per match over the
     * conversation, inside a layer that ignores pointer events, so React's tree
     * stays untouched — it only ever adds boxes next to it.
     * @param {Range[]} ranges matches in document order.
     * @param {number} current index to emphasise, or -1.
     */
    function paintOverlay(ranges, current) {
      clearOverlay()
      if (typeof document === 'undefined' || ranges.length === 0) return
      const host = resolveConversationRoot()
      if (host === null) return
      const layer = document.createElement('div')
      layer.className = 'dss-overlay-layer'
      if (getComputedStyle(host).position === 'static') {
        // The boxes are positioned against the conversation, so it has to be the
        // containing block.
        host.style.position = 'relative'
        layer.dataset.dssPositionedHost = 'true'
      }
      // `getClientRects()` reports viewport coordinates, while an absolutely
      // positioned child of `host` is offset from host's padding box. Subtracting
      // host's own viewport origin converts between them; the earlier version
      // added `scrollTop` instead, which double-counted the scroll offset and put
      // every box thousands of pixels away.
      const hostRect = host.getBoundingClientRect()
      const originX = hostRect.left + host.clientLeft
      const originY = hostRect.top + host.clientTop
      for (const [index, range] of ranges.entries()) {
        for (const rect of range.getClientRects()) {
          if (rect.width === 0 && rect.height === 0) continue
          const box = document.createElement('div')
          box.className = index === current ? 'dss-overlay-mark dss-overlay-current' : 'dss-overlay-mark'
          box.style.left = `${rect.left - originX}px`
          box.style.top = `${rect.top - originY}px`
          box.style.width = `${rect.width}px`
          box.style.height = `${rect.height}px`
          layer.appendChild(box)
        }
      }
      host.appendChild(layer)
      ensureOverlayStyles()
    }

    /** Remove the overlay layer, restoring any inline position it added. */
    function clearOverlay() {
      if (typeof document === 'undefined') return
      const layer = document.querySelector('.dss-overlay-layer')
      if (layer === null) return
      const host = layer.parentElement
      layer.remove()
      if (host !== null && layer.dataset?.dssPositionedHost === 'true') host.style.position = ''
    }

    /**
     * Install the overlay colours, resolved from the theme like the API path.
     */
    function ensureOverlayStyles() {
      const warn = readThemeColor(
        ['--dsw-alias-state-warn-primary', '--dsw-alias-state-business-primary'],
        '#f5b301',
      )
      const brand = readThemeColor(
        ['--dsw-alias-brand-primary', '--dsw-alias-state-business-primary'],
        '#3b6cf6',
      )
      const css = [
        '.dss-overlay-layer{position:absolute;inset:0;pointer-events:none;z-index:5}',
        `.dss-overlay-mark{position:absolute;background-color:${warn};opacity:.35;border-radius:2px;pointer-events:none}`,
        `.dss-overlay-current{background-color:${brand};opacity:.75;outline:1px solid ${brand}}`,
      ].join('\n')
      let node = document.getElementById(OVERLAY_STYLE_ID)
      if (node === null) {
        node = document.createElement('style')
        node.id = OVERLAY_STYLE_ID
        document.head.appendChild(node)
      }
      if (node.textContent !== css) node.textContent = css
    }

    /** Drop every highlight this plugin painted. */
    function clearHighlights() {
      clearOverlay()
      if (typeof CSS === 'undefined' || CSS.highlights === undefined) return
      try {
        CSS.highlights.delete(HIGHLIGHT_ALL)
        CSS.highlights.delete(HIGHLIGHT_CURRENT)
      } catch {
        // Nothing to clean up.
      }
    }

    /**
     * Install the `::highlight()` rules with resolved colour literals.
     *
     * `::highlight()` pseudo-elements do not accept `var()` in Chromium: a
     * custom property there is silently ignored, which is why the first version
     * painted nothing at all even though the ranges were correct. The colours are
     * therefore read from the live theme and written as literal values, and the
     * stylesheet is refreshed whenever the theme flips.
     */
    function ensureHighlightStyles() {
      if (typeof document === 'undefined') return
      // Distinct, high-contrast fills. The warn/brand tokens are preferred, but
      // every fallback is a literal colour so a token that cannot be resolved
      // still leaves the finder visibly highlighted instead of invisible.
      //
      // `--dsw-alias-brand-primary` resolves to near-black in the light theme
      // (#0f1115), which paints the current match as a dark blob rather than an
      // accent. The business-blue state token stays a saturated accent in both
      // themes, so it leads for the current match; the brand token is only a
      // fallback.
      const warn = readThemeColor(
        ['--dsw-alias-state-warn-primary', '--dsw-alias-state-business-primary'],
        '#f59e0b',
      )
      const brand = readThemeColor(
        ['--dsw-alias-state-business-primary', '--dsw-alias-brand-primary'],
        '#2f6fed',
      )
      // Text on top of the fill must contrast with it, not with the page. A fixed
      // white would vanish on a pale warn colour, so pick it against the fill.
      const textOnWarn = contrastText(warn)
      const textOnBrand = contrastText(brand)
      const css = [
        `::highlight(${HIGHLIGHT_ALL}){background-color:${warn};color:${textOnWarn}}`,
        `::highlight(${HIGHLIGHT_CURRENT}){background-color:${brand};color:${textOnBrand}}`,
      ].join('\n')
      let node = document.getElementById(HIGHLIGHT_STYLE_ID)
      if (node === null) {
        node = document.createElement('style')
        node.id = HIGHLIGHT_STYLE_ID
        document.head.appendChild(node)
      }
      if (node.textContent !== css) node.textContent = css
    }

    /**
     * Pick the text colour with the higher contrast against one fill.
     *
     * A fixed luma threshold is not enough: a saturated amber (245,179,1) lands
     * just above a naive cutoff and would take dark text at only ~2.2:1. This
     * compares both candidates with the WCAG contrast ratio and takes the winner,
     * so the phrase stays readable on any token the theme supplies.
     * @param {string} background a CSS colour literal.
     * @returns {string} `#1a1a1a` or `#ffffff`.
     */
    function contrastText(background) {
      const rgb = parseColor(background)
      if (rgb === null) return '#ffffff'
      const dark = contrastRatio(rgb, [26, 26, 26])
      const light = contrastRatio(rgb, [255, 255, 255])
      return dark > light ? '#1a1a1a' : '#ffffff'
    }

    /**
     * WCAG contrast ratio between two colours.
     * @param {[number, number, number]} a first colour channels.
     * @param {[number, number, number]} b second colour channels.
     * @returns {number} ratio from 1 to 21.
     */
    function contrastRatio(a, b) {
      const first = relativeLuminance(a)
      const second = relativeLuminance(b)
      const lighter = Math.max(first, second)
      const darker = Math.min(first, second)
      return (lighter + 0.05) / (darker + 0.05)
    }

    /**
     * WCAG relative luminance of one colour.
     * @param {[number, number, number]} rgb channels.
     * @returns {number} luminance from 0 to 1.
     */
    function relativeLuminance(rgb) {
      const [r, g, b] = rgb.map((channel) => {
        const value = channel / 255
        return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }

    /**
     * Parse the common colour notations a theme token may resolve to.
     * @param {string} value a CSS colour literal.
     * @returns {[number, number, number]|null} channels, or null when unknown.
     */
    function parseColor(value) {
      const text = String(value).trim()
      const hex = /^#([\da-f]{3}|[\da-f]{6})$/iu.exec(text)
      if (hex !== null) {
        const digits = hex[1].length === 3
          ? [...hex[1]].map(char => char + char).join('')
          : hex[1]
        return [
          Number.parseInt(digits.slice(0, 2), 16),
          Number.parseInt(digits.slice(2, 4), 16),
          Number.parseInt(digits.slice(4, 6), 16),
        ]
      }
      const fn = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/iu.exec(text)
      if (fn !== null) {
        return [Number(fn[1]), Number(fn[2]), Number(fn[3])]
      }
      return null
    }

    /**
     * Whether a range is inside the viewport right now.
     *
     * The test allows a match to stick out slightly at either edge, and is applied
     * against the conversation's own scrollport rather than the window, because the
     * transcript sits below the app chrome. Requiring a fully contained box missed
     * matches that were visible but straddled an edge: a match at y=802 in an 805px
     * viewport read as "not visible" and the finder said "无命中".
     * @param {Range} range candidate match.
     * @returns {boolean} true when the reader can see the match.
     */
    function isFullyVisible(range) {
      const rect = range.getBoundingClientRect()
      if (rect.height <= 0) return false
      const scroller = resolveConversationRoot()
      const top = scroller === null ? 0 : scroller.getBoundingClientRect().top
      const bottom = scroller === null ? window.innerHeight : scroller.getBoundingClientRect().bottom
      // Half of the box must overlap the scrollport for the match to count as seen.
      const overlapTop = Math.max(rect.top, top)
      const overlapBottom = Math.min(rect.bottom, bottom)
      return overlapBottom - overlapTop >= rect.height / 2
    }

    /**
     * Index of the match closest to the middle of the visible transcript.
     *
     * VS Code starts a search at the caret rather than at the first match, so a
     * reader who already found something on screen lands on its neighbour instead
     * of jumping back to the top of the document. The vertical centre of the
     * scrollport is the closest equivalent of that caret here.
     * @param {Range[]} ranges matches in document order.
     * @returns {number} zero-based index of the nearest match, or 0 when unknown.
     */
    function nearestMatchIndex(ranges) {
      if (ranges.length === 0) return 0
      const scroller = resolveConversationRoot()
      if (scroller === null) return 0
      const box = scroller.getBoundingClientRect()
      const middle = box.top + box.height / 2
      let best = 0
      let bestDistance = Number.POSITIVE_INFINITY
      for (let index = 0; index < ranges.length; index += 1) {
        const rect = ranges[index].getBoundingClientRect()
        // A match with no laid-out box (inside a collapsed row) cannot be measured;
        // it must not win just because its rect reads as zero.
        if (rect.height <= 0 && rect.width <= 0) continue
        const distance = Math.abs(rect.top + rect.height / 2 - middle)
        if (distance < bestDistance) {
          bestDistance = distance
          best = index
        }
      }
      return best
    }

    /**
     * The Conversation's scroll offset, used to detect the reader moving.
     * @returns {number} current offset.
     */
    function scrollOffset() {
      const scroller = resolveConversationRoot()
      return scroller === null ? 0 : Math.round(scroller.scrollTop)
    }

    /**
     * The Turn number that owns one match.
     *
     * Every rendered Turn row carries `data-chat-turn`, so walking up from the
     * matched text finds the Turn it belongs to. This is what lets a jump land on
     * the exact match inside a Turn instead of merely at the Turn's first row.
     * @param {Range} range the match to locate.
     * @returns {number|null} owning Turn, or null when the row has no marker.
     */
    function turnOfRange(range) {
      const node = range.startContainer
      const element = node?.nodeType === 1 ? node : node?.parentElement
      if (element === null || element === undefined) return null
      const row = element.closest?.(`[${TURN_ATTRIBUTE}]`)
      if (row === null || row === undefined) return null
      const value = Number(row.getAttribute(TURN_ATTRIBUTE))
      return Number.isSafeInteger(value) ? value : null
    }

    /**
     * Index of the first match that belongs to one Turn.
     *
     * A Turn renders as several rows and may hold several matches, so the first
     * match of the Turn is the natural landing point for "take me to this result".
     * @param {Range[]} ranges matches in document order.
     * @param {number} turn wanted Turn number.
     * @returns {number} zero-based index, or -1 when the Turn holds no match.
     */
    function firstMatchIndexInTurn(ranges, turn) {
      for (let index = 0; index < ranges.length; index += 1) {
        if (turnOfRange(ranges[index]) === turn) return index
      }
      return -1
    }

    /**
     * Index of the match a clicked result named.
     *
     * A Turn can hold dozens of matches, so landing on the Turn's first one is not
     * the place the reader clicked. Two facts identify the clicked occurrence, tried
     * in order of reliability:
     *
     * 1. The snippet context around the click. The rendered text around a match is
     *    distinctive even when many matches share the phrase, so the match whose
     *    neighbourhood contains the snippet's opening words wins.
     * 2. The snippet's ordinal among the Turn's matched documents, used when the
     *    snippet cannot be located (its text clipped by indexing, for example).
     *
     * @param {Range[]} ranges matches in document order.
     * @param {number} turn Turn that owns the clicked result.
     * @param {{snippet?: string, snippetIndex?: number}} options result facts.
     * @returns {number} zero-based index, or -1 when the Turn holds no match.
     */
    function pickMatchInTurn(ranges, turn, options = {}) {
      const first = firstMatchIndexInTurn(ranges, turn)
      if (first < 0) return -1
      /** Indexes of this Turn's matches, in rendered order. */
      const inTurn = []
      for (let index = first; index < ranges.length; index += 1) {
        if (turnOfRange(ranges[index]) !== turn) break
        inTurn.push(index)
      }
      if (inTurn.length === 1) return inTurn[0]
      const needle = contextKey(options.snippet)
      if (needle !== '') {
        // Compare against the text of the row holding each match: a Turn renders as
        // several rows, and the clicked result belongs to exactly one of them.
        let best = -1
        let bestScore = 0
        for (const index of inTurn) {
          const scored = scoreRowContext(ranges[index], needle)
          if (scored > bestScore) {
            bestScore = scored
            best = index
          }
        }
        if (best >= 0 && bestScore > 0) return best
      }
      const ordinal = Number(options.snippetIndex)
      if (!Number.isSafeInteger(ordinal) || ordinal < 0) return inTurn[0]
      return inTurn[Math.min(ordinal, inTurn.length - 1)]
    }

    /**
     * Extract the distinctive head of a snippet as a comparison key.
     * @param {unknown} snippet host snippet, possibly elided with `…`.
     * @returns {string} collapsed text ready for matching.
     */
    function contextKey(snippet) {
      const text = String(snippet ?? '')
        .replace(/^…/u, '')
        .replace(/…$/u, '')
        .replace(/\s+/gu, ' ')
        .trim()
      // A short head is enough to separate occurrences and survives highlighting.
      return text.length <= 40 ? text : text.slice(0, 40)
    }

    /**
     * Score how well one match's row matches the clicked snippet.
     * @param {Range} range a match.
     * @param {string} needle snippet key.
     * @returns {number} matched prefix length, or 0 when it does not apply.
     */
    function scoreRowContext(range, needle) {
      const node = range.startContainer
      const element = node?.nodeType === 1 ? node : node?.parentElement
      if (element === null || element === undefined) return 0
      const row = element.closest?.(`[${TURN_ATTRIBUTE}]`)
      const haystack = String(row?.innerText ?? row?.textContent ?? '')
        .replace(/\s+/gu, ' ')
      if (haystack === '') return 0
      for (let length = needle.length; length >= 8; length -= 4) {
        if (haystack.includes(needle.slice(0, length))) return length
      }
      return 0
    }

    /**
     * Resolve one custom property to a final colour literal.
     *
     * DSH's alias tokens point at other custom properties
     * (`--dsw-alias-brand-primary: var(--dsw-static-neutral-bluish-1000)`), and
     * `::highlight()` cannot consume a nested `var()` chain. This follows the
     * chain until it reaches a concrete colour, with a hard depth limit so a
     * cycle cannot hang the page.
     * @param {string} name custom property to resolve.
     * @param {Element|null} origin element to read from first.
     * @ returns {string} a colour literal, or '' when unresolved.
     */
    function resolveToken(name, origin) {
      const chain = []
      let current = name
      for (let depth = 0; depth < 12; depth += 1) {
        const value = readProperty(current, origin)
        if (value === '') return ''
        const nested = /^var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)$/u.exec(value.trim())
        if (nested === null) return value
        chain.push(current)
        current = nested[1]
        if (chain.includes(current)) return nested[2]?.trim() ?? ''
      }
      return ''
    }

    /**
     * Read one custom property from the nearest element that defines it.
     * @param {string} name property name.
     * @param {Element|null} preferred element to try first.
     * @returns {string} trimmed value, or ''.
     */
    function readProperty(name, preferred) {
      const origins = []
      if (preferred !== null && preferred !== undefined) origins.push(preferred)
      origins.push(document.body, document.documentElement)
      for (const origin of origins) {
        if (origin === null || origin === undefined) continue
        try {
          const value = getComputedStyle(origin).getPropertyValue(name).trim()
          if (value !== '') return value
        } catch {
          // Try the next origin.
        }
      }
      return ''
    }

    /**
     * Read a theme colour literal from wherever the theme actually defines it.
     *
     * DSH declares its `--dsw-*` tokens on `body`, not on `documentElement`, so
     * reading the document root yields an empty string. The value is also
     * resolved through any `var()` chain, because `::highlight()` needs one
     * final colour.
     * @param {readonly string[]} names custom property names, in priority order.
     * @param {string} fallback colour used when none resolve.
     * @returns {string} a CSS colour literal.
     */
    function readThemeColor(names, fallback) {
      if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return fallback
      const origin = resolveConversationRoot()
      for (const name of names) {
        const value = resolveToken(name, origin)
        if (value !== '') return value
      }
      return fallback
    }

    /**
     * Find every occurrence of a phrase in the rendered Conversation.
     *
     * The result is a list of DOM `Range`s, not elements: the Conversation is
     * React-rendered, and replacing its text nodes with `<mark>` elements (the
     * first implementation) desynchronised React's own bookkeeping — the page
     * re-rendered around the surgery and the finder scrolled to stale positions.
     * Ranges describe the same matches without touching the DOM at all.
     * @param {string} phrase searched phrase.
     * @param {Element|null} scope subtree to search, or null for the whole Conversation.
     * @param {{wholeWord?: boolean, matchCase?: boolean}} [options] match options.
     * @returns {Range[]} matches in document order.
     */
    function collectMatches(phrase, scope = null, options = {}) {
      const normalized = flattenPhrase(phrase)
      if (normalized === '') return []
      const column = scope ?? resolveConversationRoot()
      if (column === null) return []
      const matcher = buildMatcher(normalized, options)
      if (matcher === null) return []
      /** @type {Range[]} */
      const ranges = []
      const walker = document.createTreeWalker(column, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const parent = node.parentElement
          if (parent === null) return NodeFilter.FILTER_REJECT
          // Never search the panel's own chrome, script, style, or the fallback
          // overlay's boxes (which contain no text but would recurse needlessly).
          if (parent.closest('.ss-root, .ss-finder, script, style, noscript, .dss-overlay-layer')) {
            return NodeFilter.FILTER_REJECT
          }
          matcher.lastIndex = 0
          return matcher.test(node.nodeValue ?? '')
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_REJECT
        },
      })
      let node = walker.nextNode()
      while (node !== null) {
        const text = node.nodeValue ?? ''
        matcher.lastIndex = 0
        let match = matcher.exec(text)
        while (match !== null) {
          // Skip a match that is only whitespace: a highlight painted over a gap
          // looks like a stray block in the middle of nowhere.
          if (match[0].trim() !== '') {
            const range = document.createRange()
            range.setStart(node, match.index)
            range.setEnd(node, match.index + match[0].length)
            // Verify the range really covers the phrase. A `Range` built on a
            // node React is about to replace can end up addressing a different
            // character run, which paints a correctly-sized box in the wrong place.
            if (range.toString() === match[0]) ranges.push(range)
          }
          if (match[0].length === 0) matcher.lastIndex += 1
          match = matcher.exec(text)
        }
        node = walker.nextNode()
      }
      return ranges
    }

    /**
     * Find the rendered Conversation column.
     * @returns {Element|null} the scroll container, or null when no Conversation shows.
     */
    function resolveConversationRoot() {
      const scroller = document.querySelector('[data-conversation-scroll]')
      if (scroller !== null) return scroller
      const flowRow = document.querySelector('[data-chat-flow-key]')
      return flowRow?.parentElement ?? null
    }

    /**
     * Find the element that actually scrolls the transcript.
     *
     * `[data-conversation-scroll]` marks the Conversation but is not always the
     * scrollport: the view wraps it in its own overflow container. Assigning
     * `scrollTop` to the wrong element is silently reverted, so the nearest
     * scrollable ancestor is used for scrollbar movement.
     * @returns {Element|null} the scrollable element, or null when none is found.
     */
    function resolveScrollport() {
      const root = resolveConversationRoot()
      if (root === null) return null
      let element = root
      const stop = typeof document === 'undefined' ? null : document.body
      while (element !== null && element !== undefined && element !== stop) {
        if (element.scrollHeight > element.clientHeight + 4) {
          const overflow = getComputedStyle(element).overflowY
          if (overflow === 'auto' || overflow === 'scroll') return element
        }
        element = element.parentElement
      }
      return root
    }

    /** Newly mounted content needs a frame before it can be measured. */
    function nextFrame() {
      return new Promise((resolve) => {
        if (typeof requestAnimationFrame !== 'function') {
          setTimeout(resolve, 16)
          return
        }
        requestAnimationFrame(() => {
          requestAnimationFrame(resolve)
        })
      })
    }

    /**
     * Expand the collapsed ancestors that hide one match.
     *
     * DSH keeps folded rows mounted with `hidden="until-found"` and reveals them
     * from a `beforematch` listener that calls the owning React setter, so the
     * attribute is React state rather than decoration: removing it directly would
     * desynchronise the view and the next render would hide the row again. Events
     * are dispatched outermost-first because each nesting level has its own
     * listener, and the nodes are re-read afterwards as React may replace them.
     * @param {Element} root conversation scroll container.
     * @param {Range} range the match to uncover.
     * @returns {Promise<boolean>} true when an ancestor was expanded.
     */
    async function revealCollapsed(root, range, isCurrent = () => true) {
      const collapsedOf = () => {
        /** @type {Element[]} */
        const nodes = []
        // A range can span elements, and then its common ancestor sits above the
        // folded subtree. Walking the start node covers the case the reader sees.
        let element = range.startContainer?.parentElement ?? null
        while (element !== null && element !== root) {
          if (element.getAttribute('hidden') === 'until-found') nodes.push(element)
          element = element.parentElement
        }
        return nodes.reverse()
      }
      const collapsed = collapsedOf()
      if (collapsed.length === 0) return false
      // The viewport treats `beforematch` as a reading intent and cancels pending
      // auto-follow, so the scrollport hears it once before the row handlers.
      try {
        root.dispatchEvent(new Event('beforematch'))
      } catch {
        // A missing viewport listener is not a failure: the rows still hear theirs.
      }
      for (const node of collapsed) {
        if (!isCurrent() || !node.isConnected) break
        node.dispatchEvent(new Event('beforematch'))
        await nextFrame()
      }
      return true
    }

    /**
     * Await one tick, used by the bounded retry loops above.
     * @param {number} ms delay in milliseconds.
     * @returns {Promise<void>} resolves after the delay.
     */
    function delay(ms) {
      return new Promise((resolve) => {
        setTimeout(resolve, ms)
      })
    }

    /** Attribute the Chat view puts on one rendered Turn row. */
    const TURN_ATTRIBUTE = 'data-chat-turn'

    /** How long one page load is allowed to take before the walk gives up. */
    const LOAD_PAGE_TIMEOUT_MS = 4000

    /** Upper bound on pages walked, so a huge session cannot loop forever. */
    const MAX_LOAD_PAGES = 60

    /**
     * Find the rendered row for one Turn.
     * @param {number} turn Turn number.
     * @returns {HTMLElement|null} the row, or null when it is not rendered yet.
     */
    function findTurnRow(turn) {
      const root = resolveConversationRoot()
      if (root === null) return null
      // One Turn renders as several rows and some of them sit inside folds, so the
      // first match can be a zero-height row that cannot be scrolled to. Prefer a
      // row that actually occupies space.
      const rows = root.querySelectorAll(`[${TURN_ATTRIBUTE}="${turn}"]`)
      let first = null
      for (const row of rows) {
        if (first === null) first = row
        const rect = row.getBoundingClientRect()
        if (rect.height > 0) return row
      }
      return first
    }

    /**
     * The lowest Turn number currently rendered, or null when nothing is.
     * @returns {number|null} smallest rendered Turn.
     */
    function lowestRenderedTurn() {
      const root = resolveConversationRoot()
      if (root === null) return null
      let lowest = null
      for (const row of root.querySelectorAll(`[${TURN_ATTRIBUTE}]`)) {
        const value = Number(row.getAttribute(TURN_ATTRIBUTE))
        if (!Number.isSafeInteger(value)) continue
        if (lowest === null || value < lowest) lowest = value
      }
      return lowest
    }

    /**
     * Walk history backwards until one Turn is rendered.
     *
     * The Chat view loads an older page when its scrollport reaches the top, so the
     * walk parks the scrollport at the top and waits for the render to grow. It
     * reports how far it got, because a Turn that predates the loaded window cannot
     * be reached without this loop and the reader deserves to know when it stopped.
     * @param {number} turn wanted Turn number.
     * @param {(current: boolean) => boolean} isCurrent aborts a superseded walk.
     * @returns {Promise<{row: HTMLElement|null, pages: number, timedOut: boolean}>} outcome.
     */
    async function loadTurnIntoView(turn, isCurrent = () => true) {
      let row = findTurnRow(turn)
      if (row !== null) return { row, pages: 0, timedOut: false }
      // The view pages when its own scrollport reaches the top, so the walk must
      // move that element rather than the Conversation marker.
      const root = resolveScrollport()
      if (root === null) return { row: null, pages: 0, timedOut: false }
      let pages = 0
      let timedOut = false
      // Bounded wait for a Session that never renders any Turn: without this the
      // "still mounting" branch below would spin forever on an empty transcript.
      let emptyWaits = 0
      while (pages < MAX_LOAD_PAGES && isCurrent()) {
        const lowest = lowestRenderedTurn()
        // Nothing rendered at all means the view is still mounting; wait instead of
        // paging, because a page request before the first render is ignored.
        if (lowest === null) {
          emptyWaits += 1
          if (emptyWaits > 25) break
          await delay(120)
          row = findTurnRow(turn)
          if (row !== null) return { row, pages, timedOut: false }
          continue
        }
        // Every rendered Turn is already newer than the target: paging cannot help.
        if (lowest <= turn) break
        const before = lowest
        // The view only pages when its own scroll reaches the top, and it only lets a
        // plugin move it after a reading intent; `beforematch` is that signal.
        try {
          root.dispatchEvent(new Event('beforematch'))
        } catch {
          // Without a listener the assignment below may not stick; the timeout handles it.
        }
        root.scrollTop = 0
        const started = Date.now()
        // Wait for the prepended page: either the lowest Turn drops or the walk times out.
        while (Date.now() - started < LOAD_PAGE_TIMEOUT_MS) {
          await delay(120)
          if (!isCurrent()) return { row: null, pages, timedOut: false }
          row = findTurnRow(turn)
          if (row !== null) return { row, pages, timedOut: false }
          const now = lowestRenderedTurn()
          if (now !== null && now < before) break
        }
        const settled = lowestRenderedTurn()
        if (settled === null || settled >= before) {
          // No new page arrived. The Turn may have been rendered by the page that
          // triggered this wait, or history may be exhausted; one more lookup decides
          // that instead of the walk giving up silently.
          row = findTurnRow(turn)
          if (row !== null) return { row, pages, timedOut: false }
          timedOut = true
          break
        }
        pages += 1
      }
      row = findTurnRow(turn)
      return { row, pages, timedOut: row === null && timedOut }
    }

    /** Registry names this plugin owns in `CSS.highlights`. */
    const HIGHLIGHT_ALL = 'dsh-session-search-all'
    const HIGHLIGHT_CURRENT = 'dsh-session-search-current'

    /** Id of the injected stylesheet carrying the resolved highlight colours. */
    const HIGHLIGHT_STYLE_ID = 'dsh-session-search-highlight-style'

    /** Id of the injected stylesheet carrying the overlay fallback colours. */
    const OVERLAY_STYLE_ID = 'dsh-session-search-overlay-style'

    /**
     * Collapse a phrase the same way the host does before matching.
     * @param {unknown} value raw phrase.
     * @returns {string} single-line phrase.
     */
    function flattenPhrase(value) {
      return String(value ?? '').replace(/\s+/gu, ' ').trim()
    }

    /**
     * Build a case-insensitive matcher over rendered text.
     * @param {string} phrase whitespace-collapsed phrase.
     * @returns {RegExp|null} matcher, or null when the phrase is unusable.
     */
    function buildMatcher(phrase, options = {}) {
      const words = phrase.split(' ').filter(part => part !== '')
      if (words.length === 0) return null
      const pattern = words
        .map((word, index) => {
          const escaped = escapeLiteral(word)
          if (index === 0) return escaped
          const previous = words[index - 1]
          const separator = CJK_CHAR.test(previous.slice(-1)) && CJK_CHAR.test(word.slice(0, 1))
            ? '\\s*'
            : '\\s+'
          return `${separator}${escaped}`
        })
        .join('')
      try {
        // Whole-word boundaries apply around the full phrase, not separately to
        // each whitespace-delimited part. This keeps optional CJK spacing usable.
        // Unicode marks join letters, digits and underscores as word characters.
        const expression = options.wholeWord === true
          ? `(?<![\\p{L}\\p{M}\\p{N}_])${pattern}(?![\\p{L}\\p{M}\\p{N}_])`
          : pattern
        return new RegExp(expression, options.matchCase === true ? 'gu' : 'giu')
      } catch {
        return null
      }
    }

    /** Scripts written without spaces between words; a space there is optional. */
    const CJK_CHAR = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/u

    /**
     * Escape one literal phrase for a regular expression, mirroring the host
     * matcher so the emphasized span is exactly the searched span.
     * @param {string} word literal phrase.
     * @returns {string} escaped pattern fragment.
     */
    function escapeLiteral(word) {
      const chars = [...word]
      let pattern = ''
      for (let index = 0; index < chars.length; index += 1) {
        if (index > 0 && CJK_CHAR.test(chars[index - 1]) && CJK_CHAR.test(chars[index])) pattern += '\\s*'
        pattern += chars[index].replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
      }
      return pattern
    }

    /**
     * Split one snippet around the query so the match can be emphasized.
     * @param {string} snippet source text.
     * @param {string} query normalized query text.
     * @returns {React.ReactNode[]} text and `<em>` parts.
     */
    function highlight(snippet, query) {
      const text = String(snippet ?? '')
      const words = query.split(' ').filter(part => part !== '')
      if (words.length === 0 || text === '') return [text]
      const pattern = words
        .map((word, index) => {
          const escaped = escapeLiteral(word)
          if (index === 0) return escaped
          const previous = words[index - 1]
          const separator = CJK_CHAR.test(previous.slice(-1)) && CJK_CHAR.test(word.slice(0, 1))
            ? '\\s*'
            : '\\s+'
          return `${separator}${escaped}`
        })
        .join('')
      let matcher
      try {
        matcher = new RegExp(pattern, 'giu')
      } catch {
        return [text]
      }
      const parts = []
      let last = 0
      let match
      while ((match = matcher.exec(text)) !== null) {
        if (match.index > last) parts.push(text.slice(last, match.index))
        parts.push(h('em', { key: `m${match.index}` }, match[0]))
        last = match.index + match[0].length
        if (match[0].length === 0) matcher.lastIndex += 1
      }
      if (last < text.length) parts.push(text.slice(last))
      return parts.length === 0 ? [text] : parts
    }

    // ---------------------------------------------------------------- pieces

    /** Magnifier glyph used by the sidebar action and the search field. */
    function SearchIcon(props) {
      return h(
        'svg',
        {
          viewBox: '0 0 20 20',
          width: props?.size ?? 16,
          height: props?.size ?? 16,
          'aria-hidden': true,
          focusable: false,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
        },
        h('circle', { cx: 8.5, cy: 8.5, r: 5.25 }),
        h('path', { d: 'M12.5 12.5 17 17' }),
      )
    }

    /** Close glyph of the panel header. */
    function CloseIcon() {
      return h(
        'svg',
        {
          viewBox: '0 0 20 20',
          width: 16,
          height: 16,
          'aria-hidden': true,
          focusable: false,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
        },
        h('path', { d: 'M5 5l10 10M15 5 5 15' }),
      )
    }

    /**
     * Up (or down) chevron, drawn directly instead of rotating a right chevron.
     *
     * The rotated variant is what shipped a "next" button pointing right: the
     * rotation class only applied to the previous button, so the pair read as
     * "up" and "right". Drawing each direction removes the coupling entirely.
     * @param {{down?: boolean}} props `down` flips the direction.
     */
    function ArrowIcon(props) {
      return h(
        'svg',
        {
          viewBox: '0 0 16 16',
          width: 14,
          height: 14,
          'aria-hidden': true,
          focusable: false,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
        h('path', { d: props?.down === true ? 'M3.5 6 8 10.5 12.5 6' : 'M3.5 10 8 5.5 12.5 10' }),
      )
    }

    /**
     * Marker for the "start from the nearest match" switch.
     *
     * A small crosshair says "measure from here": the switch changes where a search
     * begins, not what it matches, so an arrow or a magnifier would mislead.
     */
    function OriginIcon() {
      return h(
        'svg',
        {
          viewBox: '0 0 16 16',
          width: 14,
          height: 14,
          'aria-hidden': true,
          focusable: false,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
        },
        h('circle', { cx: 8, cy: 8, r: 2.4 }),
        h('path', { d: 'M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3' }),
      )
    }


    /**
     * One session in the left column: identity, snippet and its match count.
     *
     * Selecting a row fills the right column with that session's matches, the way
     * an editor-style search shows "pick the file, then pick the hit".
     */
    function SessionSummary(props) {
      const { entry, query, selected, hoverSelect, onSelect, onOpen } = props
      const session = entry.session
      const title = session.title !== '' ? session.title : t('panel.untitled')
      const hitTime = entry.best?.time ?? session.createdAt
      const time = formatTime(hitTime)
      const matches = Number(entry.matches) || 0
      return h(
        'div',
        {
          className: `ss-row${selected ? ' ss-selected' : ''}`,
          role: 'listitem',
          'aria-current': selected === true ? 'true' : undefined,
          // Selection happens on click only. Following the pointer swapped the whole
          // right column while the reader was merely moving towards a row, which made
          // the list feel like it was jumping under the cursor.
          tabIndex: 0,
          // Following the pointer is off by default: passing the mouse over the
          // list should not replace what the right column shows.
          onMouseMove: hoverSelect === true
            ? () => {
              if (!selected) onSelect()
            }
            : undefined,
          onClick: () => onSelect(),
          onKeyDown: (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            onSelect()
          },
        },
        h(
          'div',
          { className: 'ss-rowtop' },
          h('span', { className: 'ss-rowtitle', title: `${title}${session.cwd ? `\n${session.cwd}` : ''}` }, title),
          session.live === true ? h('span', { className: 'ss-badge ss-live' }, t('panel.live')) : null,
          session.subagent === true ? h('span', { className: 'ss-badge' }, t('panel.subagent')) : null,
          h(
            'button',
            {
              type: 'button',
              className: 'ss-expand',
              onClick: (clickEvent) => {
                clickEvent.stopPropagation()
                onSelect()
                onOpen()
              },
              'aria-label': matches === 1
                ? t('panel.matches.one')
                : t('panel.matches', { n: matches }),
              title: t('panel.open'),
            },
            matches === 1 ? t('panel.matches.one') : t('panel.matches', { n: matches }),
          ),
        ),
        h(
          'div',
          { className: 'ss-rowmeta' },
          time !== '' ? h('span', null, time) : null,
          session.cwd ? h('span', { className: 'ss-path', title: session.cwd }, shortPath(session.cwd)) : null,
        ),
        entry.best !== undefined ? h('div', { className: 'ss-snippet' }, highlight(entry.best.snippet, query)) : null,
      )
    }

    /**
     * The right column: every match in the selected session.
     *
     * A match is itself a button that opens the session and searches for the
     * phrase; the copy action sits beside it so a snippet can be pasted elsewhere.
     */
    function SessionHits(props) {
      const {
        entry, query, detail, detailState, activeSeq, onOpen, onLoadMore, onHitOpen, onCopyHit,
      } = props
      const session = entry.session
      const title = session.title !== '' ? session.title : t('panel.untitled')
      const events = detail?.events ?? []
      const total = Number(detail?.total) || events.length
      return h(
        'div',
        { className: 'ss-hitscolumn' },
        h(
          'div',
          { className: 'ss-hitsheader' },
          h('span', { className: 'ss-hitscount' }, total === 1
            ? t('panel.matches.one')
            : t('panel.matches', { n: total })),
          h('span', { className: 'ss-spacer' }),
          h(
            'button',
            {
              type: 'button',
              className: 'ss-link',
              onClick: () => onOpen(),
              title: t('panel.jumpToHint'),
            },
            t('panel.open'),
          ),
        ),
        h(
          'div',
          { className: 'ss-hitscroll', role: 'list', 'aria-label': t('panel.hits.aria', { title }) },
          detailState === 'loading'
            ? h('div', { className: 'ss-state' }, t('panel.searching.session'))
            : detailState === 'error'
              ? h('div', { className: 'ss-state ss-error' }, detail?.error ?? '')
              : events.length === 0
                ? h('div', { className: 'ss-state' }, t('panel.noSessionMatches'))
                : events.map((event, index) => h(
                  'div',
                  {
                    key: event.seq,
                    className: `ss-hit${activeSeq === event.seq ? ' ss-hitActive' : ''}`,
                    role: 'listitem',
                  },
                  // The text stays selectable so a reader can take part of a match;
                  // the jump happens on a click that did not select anything. A
                  // <button> would swallow both selection and the caret.
                  h(
                    'div',
                    {
                      className: 'ss-hitbutton',
                      role: 'button',
                      tabIndex: 0,
                      title: t('panel.jumpToHint'),
                      onClick: () => {
                        // A drag that selected this match is not a jump request: the
                        // reader was marking something to copy. A selection elsewhere
                        // (the search field keeps its phrase selected) must not block it.
                        const selection = window.getSelection?.()
                        if ((selection?.toString() ?? '').trim() !== '') {
                          const node = selection?.anchorNode
                          const holder = node?.nodeType === 1 ? node : node?.parentElement
                          if (holder?.closest?.('.ss-hittext, .ss-hithead')) return
                        }
                        onHitOpen(event)
                      },
                      onKeyDown: (keyEvent) => {
                        if (keyEvent.key !== 'Enter' && keyEvent.key !== ' ') return
                        keyEvent.preventDefault()
                        onHitOpen(event)
                      },
                    },
                    h('div', { className: 'ss-hittext' }, highlight(event.snippet, query)),
                    h(
                      'div',
                      { className: 'ss-hithead' },
                      h('span', { className: 'ss-hitindex' }, `${index + 1}`),
                      `${t(`type.${event.type}`)} · ${formatTime(event.time)}`,
                    ),
                  ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'ss-hitcopy',
                        // Copy what the reader selected, else the whole snippet.
                        onClick: () => {
                          const picked = window.getSelection?.()?.toString() ?? ''
                          onCopyHit(picked.trim() !== '' ? picked : event.snippet)
                        },
                        title: t('panel.copyHit'),
                        'aria-label': t('panel.copyHit'),
                      },
                      t('panel.copyHit'),
                    ),
                )),
        ),
        detail?.hasMore === true
          ? h(
            'button',
            {
              type: 'button',
              className: 'ss-link ss-hitsmore',
              onClick: () => onLoadMore(),
            },
            t('panel.loadMore', { shown: events.length, total }),
          )
          : total > events.length
            ? h('div', { className: 'ss-hitsmore ss-hittext' }, t('panel.shownOf', { shown: events.length, total }))
            : null,
      )
    }

    /**
     * The finder dock, modelled on VS Code's find widget.
     *
     * VS Code's widget is a bar with its own search field, a live match counter,
     * two step arrows and a close button — not a badge that only reports numbers.
     * Keeping the phrase editable here is the point: the reader can refine it
     * without reopening the panel.
     */
    function FinderBar(props) {
      const {
        index, total, query, capped, originMode, matchCase, wholeWord,
        onPrev, onNext, onClose, onEditKey, onOriginMode, onMatchOption,
      } = props
      const nearest = originMode === 'nearest'
      const caseSensitive = matchCase === true
      const whole = wholeWord === true
      const inputRef = React.useRef(null)
      // The field is a draft until Enter commits it. Writing every keystroke into the
      // committed query made `onEditKey` see the two as equal, so the first search
      // after toggling the origin stepped from the old stop instead of starting from
      // the mode's origin.
      const [draft, setDraft] = React.useState(query)
      const draftText = () => String(inputRef.current?.value ?? draft).trim()
      const step = (direction) => {
        const value = draftText()
        if (value !== String(query ?? '').trim()) onEditKey?.(direction, value)
        else if (direction === 'prev') onPrev()
        else onNext()
      }
      React.useEffect(() => {
        setDraft(query)
      }, [query])
      React.useEffect(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      }, [])
      // A browser-shaped counter over the text loaded on this page.
      const count = total === 0
        ? t('finder.none')
        : t('finder.count', { index: index + 1, total })
      return h(
        'div',
        { className: 'ss-finder', role: 'search', 'aria-label': t('finder.title') },
        h(
          'div',
          { className: 'ss-finderField' },
          h(
            'svg',
            {
              className: 'ss-finderIcon',
              viewBox: '0 0 16 16',
              width: 14,
              height: 14,
              'aria-hidden': true,
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 1.6,
              strokeLinecap: 'round',
            },
            h('circle', { cx: 7, cy: 7, r: 4.5 }),
            h('path', { d: 'M10.5 10.5 14 14' }),
          ),
          h('input', {
            ref: inputRef,
            className: 'ss-finderInput',
            type: 'text',
            value: draft,
            spellCheck: false,
            autoComplete: 'off',
            maxLength: 200,
            'aria-label': t('finder.title'),
            onChange: (event) => setDraft(event.target.value),
            onKeyDown: (event) => {
              if (event.nativeEvent?.isComposing === true) return
              if (event.key === 'Enter') {
                event.preventDefault()
                // VS Code semantics: Enter steps forward, Shift+Enter back, and
                // when the phrase changed Enter re-runs the search instead.
                onEditKey?.(event.shiftKey ? 'prev' : 'next', draft)
                return
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                onClose()
              }
            },
          }),
        ),
        h('span', { className: 'ss-finderCount' }, count),
        capped ? h('span', { className: 'ss-finderCapped' }, t('finder.capped')) : null,
        h(
          'div',
          { className: 'ss-finderActions' },
          // Matching switches sit before the origin switch: they change what counts
          // as a match, which the origin only decides where to start.
          h(
            'button',
            {
              type: 'button',
              className: 'ss-finderToggle',
              onClick: () => onMatchOption?.('matchCase', draftText()),
              'aria-pressed': caseSensitive,
              'aria-label': t('finder.matchCase'),
              title: `${t('finder.matchCase')} · ${caseSensitive ? t('finder.on') : t('finder.off')}`,
            },
            h('span', { className: 'ss-finderToggleText', 'aria-hidden': true }, 'Aa'),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'ss-finderToggle',
              onClick: () => onMatchOption?.('wholeWord', draftText()),
              'aria-pressed': whole,
              'aria-label': t('finder.wholeWord'),
              title: `${t('finder.wholeWord')} · ${whole ? t('finder.on') : t('finder.off')}`,
            },
            h('span', { className: 'ss-finderToggleText', 'aria-hidden': true }, 'ab|'),
          ),
          // Origin switch: the reader can start from the match nearest the viewport
          // instead of from the first one, which is what VS Code does from a caret.
          h(
            'button',
            {
              type: 'button',
              className: 'ss-finderToggle',
              onClick: () => onOriginMode?.(nearest ? 'first' : 'nearest', draftText()),
              'aria-pressed': nearest,
              'aria-label': nearest ? t('finder.origin.nearest') : t('finder.origin.first'),
              title: `${t('finder.origin.toggle')} · ${nearest ? t('finder.origin.nearest') : t('finder.origin.first')}`,
            },
            h(OriginIcon),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'ss-finderButton',
              onClick: () => step('prev'),
              disabled: total === 0 && draftText() === String(query ?? '').trim(),
              'aria-label': t('finder.prev'),
              title: `${t('finder.prev')} (Shift+Enter)`,
            },
            h(ArrowIcon, null),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'ss-finderButton',
              onClick: () => step('next'),
              disabled: total === 0 && draftText() === String(query ?? '').trim(),
              'aria-label': t('finder.next'),
              title: `${t('finder.next')} (Enter)`,
            },
            h(ArrowIcon, { down: true }),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'ss-finderButton',
              onClick: onClose,
              'aria-label': t('finder.close'),
              title: t('finder.close'),
            },
            h(CloseIcon, null),
          ),
        ),
      )
    }

    /** Entry in the session header, sharing the host's allocated toolbar space. */
    function FinderEntry(props) {
      const view = React.useSyncExternalStore(subscribeFinderView, readFinderView, () => null)
      const expanded = view !== null && view.sessionId === props.sessionId
      return h(
        'button',
        {
          type: 'button',
          className: 'ss-findEntry',
          title: t('finder.open'),
          'aria-label': t('finder.open'),
          'aria-expanded': expanded,
          onClick: (event) => {
            if (expanded) view.onClose()
            else requestFinder(props.sessionId, event.currentTarget)
          },
        },
        h(SearchIcon, { size: 16 }),
      )
    }

    /** Render the bar only in the dock belonging to the selected session. */
    function FinderDock(props) {
      const view = React.useSyncExternalStore(subscribeFinderView, readFinderView, () => null)
      if (view === null || view.sessionId !== props.sessionId) return null
      return h('div', { className: 'ss-findDock' }, h(FinderBar, view))
    }

    /**
     * Error boundary around the panel.
     *
     * A render failure inside a slot entry otherwise leaves the whole seat blank
     * — which is exactly how a Rules-of-Hooks mistake appeared to the user as
     * "clicking the search box does nothing". Failing loudly in place, with the
     * reason and a reload hint, turns that silence into something reportable.
     */
    class PanelBoundary extends React.Component {
      /** @param {object} props component props. */
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      /**
       * Capture a render failure.
       * @param {unknown} error thrown value.
       * @returns {{error: Error}} next state.
       */
      static getDerivedStateFromError(error) {
        return { error: error instanceof Error ? error : new Error(String(error)) }
      }

      /**
       * Keep the failure visible in the console for a bug report.
       * @param {unknown} error thrown value.
       * @param {{componentStack?: string}} info React error info.
       */
      componentDidCatch(error, info) {
        console.error('[dsh-session-search] search panel failed to render', error, info?.componentStack)
      }

      /** @returns {import('react').ReactNode} the panel, or the failure notice. */
      render() {
        if (this.state.error === null) return this.props.children ?? null
        return h(
          'div',
          { className: 'ss-root', role: 'alertdialog', 'aria-label': t('panel.failed.title') },
          h(
            'div',
            { className: 'ss-panel' },
            h(
              'div',
              { className: 'ss-state' },
              h('div', { className: 'ss-stateTitle ss-error' }, t('panel.failed.title')),
              h('div', null, t('panel.failed.hint')),
              h(
                'div',
                { className: 'ss-failedDetail' },
                String(this.state.error?.message ?? this.state.error),
              ),
            ),
          ),
        )
      }
    }

    /** The registered overlay entry: the panel wrapped in its error boundary. */
    function GuardedPanel(props) {
      return h(PanelBoundary, null, h(SearchPanel, props))
    }

    /** The overlay panel. Renders nothing while closed, but keeps its styles. */
    function SearchPanel(props) {
      const visible = React.useSyncExternalStore(subscribeOpen, readOpen, () => false)
      const [query, setQuery] = React.useState('')
      const [submitted, setSubmitted] = React.useState('')
      const [hideSubagents, setHideSubagents] = React.useState(false)
      // Off by default; the reader can turn it on and the choice is remembered.
      const [hoverSelect, setHoverSelect] = React.useState(readHoverSelect)
      // 'global' searches every Session; 'session' searches the one on screen.
      const [scopeMode, setScopeMode] = React.useState('global')
      const [state, setState] = React.useState({ status: 'idle', error: null, data: null })
      const [stats, setStats] = React.useState(null)
      const [warm, setWarm] = React.useState('idle')
      const [recent, setRecent] = React.useState([])
      const [selectedIndex, setSelectedIndex] = React.useState(0)
      const [details, setDetails] = React.useState({})
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState('')
      const noticeRevisionRef = React.useRef(0)
      const [activeSeq, setActiveSeq] = React.useState(null)
      const [finder, setFinder] = React.useState(null)
      const openingRef = React.useRef(false)
      /** The matches currently painted inside the rendered Turn. */
      const rangesRef = React.useRef([])
      /** In-flight hop, cancelled when the reader steps again. */
      const navRef = React.useRef(null)
      /** Mirror of the finder state for callbacks that must not re-subscribe. */
      const finderRef = React.useRef(null)
      finderRef.current = finder
      const inputRef = React.useRef(null)
      const listRef = React.useRef(null)
      const requestRef = React.useRef(null)
      const panelRef = React.useRef(null)
      const openerRef = React.useRef(null)
      const finderOpenerRef = React.useRef(null)
      const findGenerationRef = React.useRef(0)
      /** Separate generation for Turn landings, which run alongside the finder. */
      const turnLandingRef = React.useRef(0)

      // The Session the Conversation is showing. `retainedBy.mainView` is the
      // shipped way to read that selection from a root-scoped slot.
      //
      // `useSessions` is a hook, so it must be called unconditionally at the top
      // level of this component — never inside a callback or memo body. Calling
      // it inside `useMemo` broke the Rules of Hooks and took the whole slot
      // entry down, which is why clicking the sidebar action did nothing.
      const sessionList = typeof props?.useSessions === 'function'
        ? props.useSessions((value) => value)
        : null
      const currentId = React.useMemo(() => {
        if (sessionList === null || typeof sessionList !== 'object') return null
        const byId = sessionList.byId ?? {}
        const held = Object.values(byId).find(row => (row?.retainedBy?.mainView ?? 0) > 0)
        return held !== undefined && typeof held.id === 'string' ? held.id : null
      }, [sessionList])

      // Focus the field on open and hand focus back on close.
      React.useEffect(() => {
        if (!visible) return undefined
        openerRef.current = document.activeElement
        const timer = setTimeout(() => {
          inputRef.current?.focus()
          inputRef.current?.select()
        }, 0)
        return () => {
          clearTimeout(timer)
          // Opening a session moves the app; returning focus to the trigger
          // would pull it back out of the session the user just entered.
          if (openingRef.current) {
            openingRef.current = false
            return
          }
          const opener = openerRef.current
          if (opener !== null && typeof opener.focus === 'function') opener.focus()
        }
      }, [visible])

      const clearNotice = React.useCallback(() => {
        noticeRevisionRef.current += 1
        setNotice('')
      }, [])

      // A closed panel drops in-flight search and transient notices, so neither
      // a late reply nor an earlier operation can describe the next opening.
      React.useEffect(() => {
        if (visible) return undefined
        requestRef.current?.abort()
        requestRef.current = null
        clearNotice()
        return undefined
      }, [visible, clearNotice])

      // Teardown: drop the painted highlights, so an unloaded plugin never
      // leaves tints on the Conversation it no longer owns.
      React.useEffect(() => () => {
        findGenerationRef.current += 1
        // Cancel a landing still walking history: it outlives the component
        // otherwise and touches a scrollport that no longer exists.
        turnLandingRef.current += 1
        clearHighlights()
      }, [])

      // Warm the host index when the panel opens, so the first keystroke does
      // not pay for reading every session log. Fire-and-forget: the reply is
      // immediate and a search that lands mid-warm joins the same pass.
      React.useEffect(() => {
        if (!visible) return undefined
        let cancelled = false
        void call('warm', {}).then((reply) => {
          if (cancelled) return
          if (reply.stats !== undefined) setStats(reply.stats)
          setWarm(reply.started === true ? 'building' : 'ready')
        }).catch(() => {
          // A failed warm-up is not worth a banner: the search path reports it.
          if (!cancelled) setWarm('ready')
        })
        // Recent sessions fill the empty state, so a reader who cannot recall a
        // phrase still has a way in.
        void call('list', { limit: 8 }).then((reply) => {
          if (cancelled) return
          setRecent(reply.sessions ?? [])
        }).catch(() => {
          if (!cancelled) setRecent([])
        })
        return () => {
          cancelled = true
        }
      }, [visible])

      const runSearch = React.useCallback(async (text, hide = hideSubagents, scope = scopeMode) => {
        const normalized = text.trim()
        requestRef.current?.abort()
        clearNotice()
        if (normalized === '') {
          setSubmitted('')
          setState({ status: 'idle', error: null, data: null })
          return
        }
        // Scoping to the current conversation needs its id; refuse rather than
        // silently widening the search to everything.
        if (scope === 'session' && (currentId === null || currentId === '')) {
          setState({ status: 'error', error: t('panel.noCurrentSession'), data: null })
          return
        }
        const controller = new AbortController()
        requestRef.current = controller
        setSubmitted(normalized)
        setSelectedIndex(0)
        setState({ status: 'loading', error: null, data: null })
        try {
          const data = await call('search', {
            query: normalized,
            // The index holds only what the Chat view shows, so there is no type
            // to choose: every search is a search of the readable transcript.
            types: [],
            // Filtered on the host, before ranking is truncated, so the counts
            // and the rows describe the same corpus.
            excludeSubagents: hide,
            ...(scope === 'session' ? { sessionId: currentId } : {}),
          }, controller.signal)
          if (controller.signal.aborted) return
          setState({ status: 'ready', error: null, data, coldStart: data.coldStart === true })
          if (data.stats !== undefined) setStats(data.stats)
          setWarm('ready')
        } catch (error) {
          if (controller.signal.aborted || error?.name === 'AbortError') return
          setState({
            status: 'error',
            error: error instanceof Error ? error.message : String(error),
            data: null,
          })
        }
      }, [hideSubagents, scopeMode, currentId, clearNotice])

      /**
       * Load the matches of one session into the right column.
       *
       * The right column always describes the selected session, so this runs when
       * the selection changes rather than on an explicit expand.
       * @param {string} sessionId session whose matches are wanted.
       */
      const selectSession = React.useCallback(async (sessionId) => {
        if (sessionId === '' || submitted === '') return
        // Reuse a page already read for this query; only its missing pages cost
        // a request.
        const cached = details[sessionId]
        if (cached?.state === 'ready' && cached.query === submitted) return
        setDetails((current) => ({ ...current, [sessionId]: { state: 'loading', query: submitted } }))
        try {
          const data = await call('session', { sessionId, query: submitted, offset: 0 })
          setDetails((current) => ({ ...current, [sessionId]: { state: 'ready', query: submitted, data } }))
        } catch (error) {
          setDetails((current) => ({
            ...current,
            [sessionId]: {
              state: 'error',
              query: submitted,
              data: { error: error instanceof Error ? error.message : String(error) },
            },
          }))
        }
      }, [submitted, details])

      const loadMore = React.useCallback(async (sessionId) => {
        const cached = details[sessionId]
        if (cached?.state !== 'ready' || cached.data?.hasMore !== true) return
        const nextOffset = (cached.data.offset ?? 0) + (cached.data.events?.length ?? 0)
        setDetails((current) => ({ ...current, [sessionId]: { ...cached, state: 'loading' } }))
        try {
          const data = await call('session', {
            sessionId,
            query: submitted,
            offset: nextOffset,
            limit: 20,
          })
          setDetails((current) => {
            const previous = current[sessionId]?.data
            return {
              ...current,
              [sessionId]: {
                ...current[sessionId],
                state: 'ready',
                data: {
                  ...data,
                  events: [...(previous?.events ?? []), ...(data.events ?? [])],
                  offset: previous?.offset ?? 0,
                },
              },
            }
          })
        } catch (error) {
          setDetails((current) => ({
            ...current,
            [sessionId]: {
              ...current[sessionId],
              state: 'error',
              data: { error: error instanceof Error ? error.message : String(error) },
            },
          }))
        }
      }, [details, submitted])

      /**
       * Paint every visible match immediately, then land on the requested stop.
       *
       * VS Code's finder never waits to show something: it highlights the
       * matches already on screen the instant a step is requested, and reveals
       * further ones as the view scrolls. The first implementation only painted
       * after the target Turn had fully rendered, so a slow hop looked like a
       * dead button and the reader lost the highlight they were standing on.
       * @param {{turn: number|null}} hit the stop to land on.
       */
      /**
       * Highlight one match among the ones currently on screen.
       *
       * The Conversation's virtualiser pins its own scroll offset, so a
       * programmatic scroll to an off-screen match is reverted within a second and
       * cannot work. The finder therefore owns the *visible* matches: stepping
       * walks them in order, and crossing a screen boundary is a scroll the reader
       * performs (or the explicit "next batch" action).
       *
       * Stops are addressed by an ordinal into the visible list, not by a host hit:
       * a host hit counts events, while several events can render inside one
       * screen, and only the rendered list tells the two apart.
       * @param {number} stop zero-based index into the visible matches.
       * @param {{restart?: boolean}} [options] `restart` when the phrase changed.
       */
      /**
       * Paint one match and keep the reader on it.
       *
       * Every stop is a match already present in the DOM, so this never has to move
       * the transcript far: the virtualiser reverts a programmatic `scrollTop` within
       * a moment, which is what made every earlier "jump to a far match" design
       * unreliable.
       * @param {number} stop zero-based ordinal into the rendered matches.
       * @param {{phrase?: string, restart?: boolean}} options context.
       */
      /**
       * Scroll the nearest scrollable ancestors so one match is visible.
       *
       * A match can sit inside a nested scrollport (a process group caps its body
       * height), so centring only the outer transcript still leaves it clipped.
       * Each scrollable ancestor is centred from the innermost outwards.
       * @param {Range} range the match to reveal.
       */
      function scrollRangeIntoScrollers(range) {
        for (let element = range.startContainer?.parentElement ?? null; element !== null; element = element.parentElement) {
          if (element.scrollHeight > element.clientHeight + 1) {
            const box = element.getBoundingClientRect()
            const rect = range.getBoundingClientRect()
            const desired = element.scrollTop + (rect.top - box.top) - (box.height / 2 - rect.height / 2)
            const max = Math.max(0, element.scrollHeight - element.clientHeight)
            const next = Math.max(0, Math.min(max, desired))
            if (Math.abs(next - element.scrollTop) >= 1) element.scrollTop = next
          }
          if (element.hasAttribute('data-conversation-scroll')) break
        }
        // The virtualiser re-measures after a fold changes and can overwrite a
        // plain `scrollTop` assignment. Asking the element itself to scroll makes
        // the browser pick the right containers and survives that re-measure, which
        // is what a fold-revealed match needs.
        const visible = resolveConversationRoot()
        if (visible !== null) {
          const rect = range.getBoundingClientRect()
          const box = visible.getBoundingClientRect()
          if (rect.top < box.top || rect.bottom > box.bottom) {
            range.startContainer?.parentElement?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' })
          }
        }
      }

      /**
       * Bring one match to the middle of the transcript, and keep it there.
       *
       * The view reverts a plugin's scroll while it still owns the position from its
       * own landing, so the alignment is repeated until it holds. Each correction is
       * computed from the live rect, which also covers the layout settling after a
       * fold expands.
       * @param {Range} range the match to reveal.
       * @param {() => boolean} isCurrent aborts a superseded landing.
       * @returns {Promise<boolean>} true when the match ended up visible.
       */
      async function landOnRange(range, isCurrent = () => true) {
        const port = resolveScrollport()
        if (port === null) return false
        try {
          port.dispatchEvent(new Event('beforematch'))
        } catch {
          // Without a listener the first attempt may be reverted; the retry covers it.
        }
        await delay(60)
        for (let attempt = 0; attempt < 14; attempt += 1) {
          if (!isCurrent()) return false
          if (range.startContainer?.isConnected === false) return false
          const rect = range.getBoundingClientRect()
          if (rect.height <= 0) {
            // A match inside a fold has no box until that fold opens. Reveal it first:
            // skipping it would leave the reader at a different match entirely.
            const revealed = await revealCollapsed(port, range, isCurrent)
            if (!isCurrent()) return false
            if (revealed) {
              await delay(140)
              continue
            }
            await delay(120)
            continue
          }
          const box = port.getBoundingClientRect()
          const drift = (rect.top + rect.bottom) / 2 - (box.top + box.bottom) / 2
          if (Math.abs(drift) < Math.max(20, box.height * 0.08)) return true
          const max = Math.max(0, port.scrollHeight - port.clientHeight)
          port.scrollTop = Math.max(0, Math.min(max, port.scrollTop + drift))
          await delay(140)
        }
        return isFullyVisible(range)
      }

      const landOnStop = React.useCallback(async (stop, options = {}) => {
        // The finder state update is asynchronous, so the ref still holds the
        // previous value on the call that immediately follows it. The caller passes
        // the phrase it just committed.
        const phrase = options.phrase ?? finderRef.current?.query ?? ''
        // `keepPosition` paints and counts without moving the viewport: a landing on a
        // Turn must not be undone by the finder choosing its own scroll position.
        const keepPosition = options.keepPosition === true
        const generation = ++findGenerationRef.current
        if (phrase === '') return
        // Match options travel with the phrase: a search and its repaint must use the
        // same ones or the counter and the highlight would disagree.
        const matchOptions = {
          wholeWord: (options.wholeWord ?? finderRef.current?.wholeWord) === true,
          matchCase: (options.matchCase ?? finderRef.current?.matchCase) === true,
        }
        const initial = collectMatches(phrase, null, matchOptions)
        if (initial.length === 0) {
          rangesRef.current = []
          paintHighlights([], -1)
          setFinder((current) => (current === null ? current : { ...current, stop: 0, total: 0 }))
          return
        }
        const first = ((stop % initial.length) + initial.length) % initial.length
        // Identify the target by the text node it starts in, not by the ordinal:
        // expanding a fold can change how many matches are rendered, so replaying
        // the index afterwards could land on a different sentence.
        let chosen = initial[first]
        const origin = chosen.startContainer
        const originOffset = chosen.startOffset
        rangesRef.current = initial
        paintHighlights(initial, first)
        const root = resolveConversationRoot()
        const isCurrent = () => generation === findGenerationRef.current && resolveConversationRoot() === root
        const expanded = root !== null && await revealCollapsed(root, chosen, isCurrent)
        if (!isCurrent()) return
        if (expanded) {
          // The visible match set can change while rows re-render, so re-find the
          // same text position instead of trusting the earlier list.
          const reopened = collectMatches(phrase, null, matchOptions)
          const same = reopened.find((range) => range.startContainer === origin && range.startOffset === originOffset)
          const pool = reopened.length > 0 ? reopened : initial
          chosen = same ?? pool[Math.min(first, pool.length - 1)]
          rangesRef.current = pool
          paintHighlights(pool, Math.max(0, pool.indexOf(chosen)))
        }
        // Count and highlight first, then move the viewport. Splitting them keeps the
        // bar correct even when the view cannot be scrolled (a detached transcript, a
        // layout that has not settled); the scroll only decides what is on screen.
        setFinder((current) => {
          if (current === null || generation !== findGenerationRef.current || current.query !== phrase) return current
          const pool = rangesRef.current
          const index = Math.max(0, pool.indexOf(chosen))
          const next = { ...current, stop: index, total: pool.length }
          if (current.stop === next.stop && current.total === next.total) return current
          return next
        })
        // Reveal the chosen match. Off-screen and nested-scroll matches both need it.
        // `landOnRange` also survives the view reclaiming its own scroll, which a bare
        // assignment does not: that reclaim is what made a step bounce straight back.
        if (!keepPosition) await landOnRange(chosen, () => generation === findGenerationRef.current)
      }, [])

      /**
       * Start the floating finder for the page on screen.
       *
       * This is a browser-style find: it searches the text already rendered in the
       * transcript, so every stop is a place the reader can actually see. A session's
       * older history is not loaded yet, and a stop the reader cannot reach is worse
       * than no stop at all.
       * @param {string} sessionId Session on screen, echoed for the panel's benefit.
       * @param {string} phrase searched phrase.
       * @param {{keepPosition?: boolean}} [options] paint without moving the viewport.
       * @returns {Promise<void>} resolves once the first landing is painted.
       */
      const startFinder = React.useCallback(async (sessionId, phrase, options = {}) => {
        const trimmed = String(phrase ?? '').trim()
        // Tolerate an explicit null: callers used to pass one as a placeholder.
        const opts = options ?? {}
        // Open the bar first: the reader asked for it, so it must appear even when the
        // phrase is empty or has no match.
        // The remembered origin decides where a fresh finder starts.
        const mode = finderRef.current?.originMode ?? readOriginMode()
        // Matching switches keep their state across searches and reloads.
        const remembered = readFinderOptions()
        const wholeWord = finderRef.current?.wholeWord === true || (finderRef.current === null && remembered.wholeWord === true)
        const matchCase = finderRef.current?.matchCase === true || (finderRef.current === null && remembered.matchCase === true)
        setFinder({ sessionId, query: trimmed, stop: 0, total: 0, originMode: mode, wholeWord, matchCase })
        if (trimmed === '') return
        // A first run starts where the reader is looking when the nearest mode is on.
        const start = mode === 'nearest'
          ? nearestMatchIndex(collectMatches(trimmed, null, { wholeWord, matchCase }))
          : 0
        void landOnStop(start, {
          restart: true,
          phrase: trimmed,
          wholeWord,
          matchCase,
          keepPosition: opts.keepPosition === true,
        })
      }, [landOnStop])

      // A header entry belongs to a separate slot tree from this controller.
      React.useEffect(() => subscribeFinderRequest((sessionId, opener) => {
        finderOpenerRef.current = opener
        void startFinder(sessionId, '')
      }), [startFinder])

      /** Step to the next or previous match among the loaded text. */
      const stepFinder = React.useCallback((delta) => {
        const current = finderRef.current
        if (current === null) return
        void landOnStop((current.stop ?? 0) + delta, { phrase: current.query })
      }, [landOnStop])


      /** Re-run the finder for a new phrase, keeping the same Session. */
      const restartFinder = React.useCallback(async (phrase) => {
        const current = finderRef.current
        if (current === null) return
        const trimmed = String(phrase ?? '').trim()
        clearHighlights()
        rangesRef.current = []
        if (trimmed === '') {
          findGenerationRef.current += 1
          setFinder({ ...current, query: '', stop: 0, visible: 0, total: 0, capped: false })
          return
        }
        await startFinder(current.sessionId, trimmed)
      }, [startFinder])

      /**
       * Switch where a search starts, and re-land immediately.
       *
       * The reader toggles this while looking at a match, so the result has to be
       * visible at once: with the nearest origin on, the same phrase re-landed on
       * the match closest to the viewport centre instead of the first one.
       * @param {'first'|'nearest'} mode next origin.
       */
      const setOriginMode = React.useCallback((mode, draft) => {
        const next = mode === 'nearest' ? 'nearest' : 'first'
        const current = finderRef.current
        if (current === null) return
        const phrase = String(draft ?? current.query).trim()
        // Update the ref too: `startFinder` reads the mode from it, and a search that
        // runs before the next render would otherwise use the previous mode.
        finderRef.current = { ...current, query: phrase, originMode: next }
        writeOriginMode(next)
        setFinder((state) => (state === null ? state : { ...state, query: phrase, originMode: next }))
        if (phrase === '') {
          findGenerationRef.current += 1
          rangesRef.current = []
          clearHighlights()
          setFinder((state) => (state === null ? state : { ...state, stop: 0, total: 0 }))
          return
        }
        const matchOptions = { wholeWord: current.wholeWord === true, matchCase: current.matchCase === true }
        const start = next === 'nearest'
          ? nearestMatchIndex(collectMatches(phrase, null, matchOptions))
          : 0
        void landOnStop(start, { phrase, ...matchOptions })
      }, [landOnStop])

      /**
       * Turn one matching switch on or off and re-run the current phrase.
       *
       * `matchCase` and `wholeWord` change what counts as a match, so the painted
       * set and the counter must be rebuilt rather than patched in place.
       * @param {'matchCase'|'wholeWord'} name switch to flip.
       */
      const setMatchOption = React.useCallback((name, draft) => {
        const current = finderRef.current
        if (current === null) return
        const phrase = String(draft ?? current.query).trim()
        const next = { ...current, query: phrase, [name]: !(current[name] === true) }
        // Keep the ref in step so a search started before the next render sees this.
        finderRef.current = next
        writeFinderOptions(next)
        setFinder((state) => (state === null ? state : { ...state, query: phrase, [name]: next[name] }))
        if (phrase === '') {
          findGenerationRef.current += 1
          rangesRef.current = []
          clearHighlights()
          setFinder((state) => (state === null ? state : { ...state, stop: 0, total: 0 }))
          return
        }
        const matchOptions = { wholeWord: next.wholeWord === true, matchCase: next.matchCase === true }
        // A changed match set moves every stop: restart from the mode's origin.
        const start = next.originMode === 'nearest'
          ? nearestMatchIndex(collectMatches(next.query, null, matchOptions))
          : 0
        void landOnStop(start, { phrase: next.query, ...matchOptions })
      }, [landOnStop])

      // Keep the highlight colours in step with the theme: the ::highlight()
      // rules hold literals, so a light/dark switch has to repaint them.
      React.useEffect(() => {
        if (finder === null) return undefined
        const observer = new MutationObserver(() => {
          ensureHighlightStyles()
        })
        observer.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-theme', 'class', 'style'],
        })
        return () => observer.disconnect()
      }, [finder === null])
      // VS Code's finder answers Enter and Shift+Enter from anywhere in the
      // Conversation, so stepping never requires going back to the dock. F3 and
      // Shift+F3 do the same for readers who use the function-key convention.
      React.useEffect(() => {
        if (finder === null || finder.total === 0) return undefined
        const onKey = (event) => {
          if (event.isComposing) return
          const isEnter = event.key === 'Enter'
          const isF3 = event.key === 'F3'
          if (!isEnter && !isF3) return
          // Never steal Enter from a field, an editor, or a button.
          const target = event.target
          if (target instanceof Element) {
            if (target.closest('input, textarea, [contenteditable="true"], [contenteditable=""], .ss-root')) return
          }
          event.preventDefault()
          event.stopPropagation()
          stepFinder(event.shiftKey ? -1 : 1)
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
      }, [finder === null, finder?.total, stepFinder])

      /**
       * Land on one Turn of the Session already on screen.
       *
       * History may not cover the Turn yet, so this walks older pages first and
       * expands the folds that hide the row. The arrival is flashed with a short
       * outline, because a scroll alone does not say which row was meant.
       * @param {number} turn wanted Turn number.
       * @returns {Promise<boolean>} true when the Turn was reached.
       */
      const landOnTurn = React.useCallback(async (turn, options = {}) => {
        // A Turn landing and a finder run are independent: sharing one generation
        // would let starting the finder cancel the walk that had just finished.
        const generation = ++turnLandingRef.current
        const isCurrent = () => generation === turnLandingRef.current
        // The finder is left open: it was started with `keepPosition`, so it paints
        // without touching the scrollport and never competes with the landing.
        await nextFrame()
        // Let the Session mount before the first lookup; a fresh Session has no rows.
        await delay(80)
        if (!isCurrent()) return false
        let row = findTurnRow(turn)
        if (row === null) {
          const outcome = await loadTurnIntoView(turn, isCurrent)
          if (!isCurrent()) return false
          row = outcome.row
        }
        if (row === null) return false
        // A Turn inside a fold must be revealed before it can be scrolled to.
        const hidden = row.getAttribute('hidden') === 'until-found'
          || row.closest('[hidden="until-found"]') !== null
        if (hidden) {
          const root = resolveConversationRoot()
          if (root !== null) {
            const fold = row.closest('[hidden="until-found"]') ?? row
            try {
              root.dispatchEvent(new Event('beforematch'))
            } catch {
              // The rows carry their own listeners; a missing root one is harmless.
            }
            fold.dispatchEvent(new Event('beforematch'))
            await nextFrame()
            if (!isCurrent()) return false
          }
        }
        const settled = findTurnRow(turn) ?? row
        // `scrollIntoView` and a bare `scrollTop` assignment are both reverted while the
        // view still owns the scroll from its own last landing. It hands ownership back
        // on a reading intent, and `beforematch` is the one such event a plugin can
        // dispatch (the rest are real wheel/pointer/key input). Announcing the intent
        // first is what makes the alignment below hold.
        const root = resolveScrollport()
        if (root !== null) {
          try {
            root.dispatchEvent(new Event('beforematch'))
          } catch {
            // No listener is harmless: the assignment below then simply may not stick.
          }
          await delay(60)
          if (!isCurrent()) return false
        }
        if (root !== null) {
          // The height the browser reports right after a fold expands is stale for a
          // moment, so the alignment is retried on a timer rather than on frames: a
          // correction computed from a stale layout overshoots and is then reverted.
          for (let attempt = 0; attempt < 14; attempt += 1) {
            if (!isCurrent()) return false
            const current = findTurnRow(turn) ?? settled
            if (current.isConnected !== true) break
            const box = root.getBoundingClientRect()
            const rect = current.getBoundingClientRect()
            if (rect.height <= 0) {
              await delay(120)
              continue
            }
            const drift = (rect.top + rect.bottom) / 2 - (box.top + box.bottom) / 2
            if (Math.abs(drift) < Math.max(24, box.height * 0.08)) break
            const max = Math.max(0, root.scrollHeight - root.clientHeight)
            root.scrollTop = Math.max(0, Math.min(max, root.scrollTop + drift))
            await delay(140)
          }
          if (!isCurrent()) return false
        }
        const at = findTurnRow(turn) ?? settled
        at.classList.add('ss-turnLanding')
        setTimeout(() => at.classList.remove('ss-turnLanding'), 1600)
        // A Turn holds many rows and many matches, so landing on its first row can
        // still leave the clicked match far below. Prefer the occurrence the result
        // named; fall back to the Turn's first match when it cannot be identified.
        const finder = finderRef.current
        if (finder !== null && finder.query !== '' && isCurrent()) {
          const pool = collectMatches(finder.query, null, {
            wholeWord: finder.wholeWord === true,
            matchCase: finder.matchCase === true,
          })
          const index = pickMatchInTurn(pool, turn, options)
          if (index >= 0) {
            rangesRef.current = pool
            paintHighlights(pool, index)
            setFinder((state) => (state === null ? state : { ...state, stop: index, total: pool.length }))
            // Unconditional: a match inside a fold measures as zero until it opens, so
            // asking whether it is visible would skip exactly the case that matters.
            await landOnRange(pool[index], isCurrent)
          }
        }
        return true
      }, [])

      /**
       * Reveal the first match already on the loaded page.
       *
       * Used when a result carries no Turn number: the reader still expects the
       * phrase to be found for them instead of pressing Enter after the session opens.
       * @returns {Promise<boolean>} true when a match was brought into view.
       */
      const landOnFirstMatch = React.useCallback(async () => {
        const finder = finderRef.current
        if (finder === null || finder.query === '') return false
        const generation = ++turnLandingRef.current
        const isCurrent = () => generation === turnLandingRef.current
        await nextFrame()
        if (!isCurrent()) return false
        const pool = collectMatches(finder.query, null, {
          wholeWord: finder.wholeWord === true,
          matchCase: finder.matchCase === true,
        })
        if (pool.length === 0) return false
        const index = Math.max(0, Math.min(finder.stop ?? 0, pool.length - 1))
        rangesRef.current = pool
        paintHighlights(pool, index)
        setFinder((state) => (state === null ? state : { ...state, stop: index, total: pool.length }))
        // A folded match measures as zero height, so it must be revealed rather than
        // skipped; landOnRange does that when the rect has no box.
        await landOnRange(pool[index], isCurrent)
        return true
      }, [])

      /**
       * Open a Session and optionally land on one of its Turns.
       *
       * The Chat view exposes no jump API to plugins, but every rendered Turn carries
       * `data-chat-turn`, so the landing walks history until that Turn is rendered
       * and then scrolls to it. Starting the finder afterwards keeps the phrase
       * highlighted without its own scroll fighting the Turn walk.
       * @param {string} sessionId Session to open.
       * @param {string} phrase phrase to keep highlighted, or '' for none.
       * @param {number|null} turn Turn to land on, or null to leave the position alone.
       * @param {{snippetIndex?: number}} [hint] which match inside that Turn to land on.
       */
      const openSession = React.useCallback((sessionId, phrase = '', turn = null, hint = {}) => {
        const ctx = contextRef.current
        clearNotice()
        const target = Number.isSafeInteger(turn) ? turn : null
        try {
          const uiWorkspace = ctx?.get?.('uiWorkspace')
          if (uiWorkspace !== undefined && typeof uiWorkspace.openSession === 'function') {
            uiWorkspace.openSession(sessionId)
            // Only suppress focus restoration after opening actually succeeded.
            openingRef.current = true
            setOpen(false)
            if (target !== null || phrase !== '') {
              void (async () => {
                // The bar opens immediately and paints without touching the viewport,
                // so it never sits behind a history walk. Awaiting it means the phrase
                // and its switches exist before the landing looks them up.
                if (phrase !== '') await startFinder(sessionId, phrase, { keepPosition: true })
                if (target !== null) {
                  await landOnTurn(target, hint)
                } else if (phrase !== '') {
                  // No Turn known: reveal the first match on the loaded page rather
                  // than leaving the reader at the top to press Enter themselves.
                  await landOnFirstMatch()
                }
              })()
            }
            return
          }
        } catch {
          openingRef.current = false
          // Fall through to the inline message.
        }
        // A failed open must not replace the results the user just searched for,
        // and it must not name an internal service in the copy.
        setNotice(t('panel.openFailed', { message: sessionId === '' ? '' : t('panel.openUnavailable') }))
      }, [startFinder, landOnTurn, landOnFirstMatch, clearNotice])

      const reindex = React.useCallback(async () => {
        if (busy) return
        setBusy(true)
        clearNotice()
        const revision = noticeRevisionRef.current
        const opening = openRevision
        try {
          await call('reindex', {})
          if (readOpen() && openRevision === opening && noticeRevisionRef.current === revision && submitted !== '') {
            await runSearch(submitted)
          }
        } catch (error) {
          // Rebuilding is maintenance: a failure belongs in the notice line, not
          // in place of the results that are still valid.
          if (readOpen() && openRevision === opening && noticeRevisionRef.current === revision) {
            setNotice(error instanceof Error ? error.message : String(error))
          }
        } finally {
          setBusy(false)
        }
      }, [busy, submitted, runSearch, clearNotice])

      const rows = React.useMemo(
        () => (state.data?.sessions ?? []).map(entry => ({ entry, key: entry.session.sessionId })),
        [state.data],
      )

      /** The session whose matches the right column shows. */
      const activeRow = rows[selectedIndex]
      const activeSessionId = activeRow?.entry.session.sessionId ?? ''

      // The right column describes the selected session, so its matches load as
      // soon as the selection settles instead of waiting for an explicit expand.
      React.useEffect(() => {
        if (activeSessionId === '' || submitted === '') return
        void selectSession(activeSessionId)
      }, [activeSessionId, submitted, selectSession])

      // A filter change can shrink the list under the cursor: clamp instead of
      // rendering no selection at all.
      React.useEffect(() => {
        setSelectedIndex((current) => (rows.length === 0 ? 0 : Math.min(current, rows.length - 1)))
      }, [rows.length])

      const onKeyDown = (event) => {
        if (event.key === 'Escape') {
          // A composing IME uses Escape to cancel its candidate list.
          if (event.nativeEvent?.isComposing === true) return
          event.preventDefault()
          // Escape clears a typed phrase first; a second one closes the panel.
          if (query !== '') {
            setQuery('')
            void runSearch('')
            return
          }
          setOpen(false)
          return
        }
        if (event.key === 'Tab') {
          // Keep focus inside the dialog: the panel sits above the whole app, so
          // letting Tab walk into the page behind it loses the reading position.
          const panel = panelRef.current
          if (panel === null) return
          const focusable = panel.querySelectorAll(
            'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
          )
          if (focusable.length === 0) return
          const first = focusable[0]
          const last = focusable[focusable.length - 1]
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
          return
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          if (rows.length === 0) return
          const step = event.key === 'ArrowDown' ? 1 : -1
          setSelectedIndex((current) => Math.max(0, Math.min(rows.length - 1, current + step)))
          return
        }
        if (event.key === 'Enter' && event.nativeEvent?.isComposing !== true) {
          // Native buttons (including recent sessions and hit actions) handle
          // Enter themselves; do not replace their activation with a search.
          if (event.target?.closest?.('button')) return
          event.preventDefault()
          // The field always searches; only the list opens. Typing a second
          // phrase must never jump into the first result of the previous one.
          const inField = inputRef.current !== null && event.target === inputRef.current
          if (inField) {
            void runSearch(query)
            return
          }
          const row = rows[selectedIndex]
          if (state.status === 'ready' && row !== undefined) {
            openSession(row.entry.session.sessionId, submitted)
            return
          }
          void runSearch(query)
        }
      }

      // Keep the selected row inside the scroll viewport.
      React.useEffect(() => {
        if (!visible) return
        const list = listRef.current
        if (list === null) return
        const row = list.querySelector('.ss-selected')
        if (row !== null && typeof row.scrollIntoView === 'function') {
          row.scrollIntoView({ block: 'nearest' })
        }
      }, [selectedIndex, visible, rows.length])

      // Repaint when the Conversation's text actually changes under the finder.
      //
      // A `Range` is a snapshot of offsets into specific text nodes: once React
      // re-renders a row, those nodes are replaced and the old ranges point at
      // whatever now sits at those offsets — which is why the marks appeared at
      // the wrong place with the right size. This compares the rendered text and
      // rebuilds the ranges only when it really moved, so the paint always refers
      // to the current DOM.
      React.useEffect(() => {
        if (finder === null || finder.query === '') return undefined
        const column = resolveConversationRoot()
        if (column === null) return undefined
        let pending = null
        const repaint = () => {
          if (pending !== null) return
          pending = setTimeout(() => {
            pending = null
            const current = finderRef.current
            if (current === null) return
            // Re-paint against the current DOM. The stop index is preserved so the
            // reader stays where they were when rows mount or unmount underneath.
            const pool = collectMatches(current.query, null, {
              wholeWord: current.wholeWord === true,
              matchCase: current.matchCase === true,
            })
            if (pool.length === 0) {
              rangesRef.current = []
              paintHighlights([], -1)
              setFinder((state) => (state === null ? state : { ...state, total: 0 }))
              return
            }
            const index = Math.min(current.stop ?? 0, pool.length - 1)
            rangesRef.current = pool
            paintHighlights(pool, index)
            setFinder((state) => {
              if (state === null) return state
              if (state.total === pool.length && state.stop === index) return state
              return { ...state, total: pool.length, stop: index }
            })
          }, 150)
        }
        // Scrolling is what changes the visible set, and a scroll does not always
        // mutate the DOM — the virtualiser only re-renders when the window moves
        // far enough. Listening to the scroll as well is what keeps the counter
        // and the highlight honest while the reader browses.
        column.addEventListener('scroll', repaint, { passive: true })
        const observer = new MutationObserver((records) => {
          // Highlights paint through `CSS.highlights`, so this plugin never
          // mutates the column itself and cannot retrigger its own observer.
          // `hidden` matters too: expanding or folding a row changes which text
          // is on screen without touching the nodes themselves.
          if (records.some(record => record.type === 'childList'
            || record.type === 'characterData'
            || (record.type === 'attributes' && record.attributeName === 'hidden'))) {
            repaint()
          }
        })
        observer.observe(column, {
          childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'],
        })
        // Paint once on mount so the state reflects the current view immediately.
        repaint()
        return () => {
          column.removeEventListener('scroll', repaint)
          observer.disconnect()
          if (pending !== null) clearTimeout(pending)
        }
      }, [finder?.query, finder === null])

      const closeFinder = React.useCallback(() => {
        findGenerationRef.current += 1
        clearHighlights()
        rangesRef.current = []
        setFinder(null)
        const opener = finderOpenerRef.current
        finderOpenerRef.current = null
        if (opener?.isConnected !== false) opener?.focus()
      }, [])

      // Publish the controller to the session's dock without nesting a fixed
      // overlay over the header or the right sidebar.
      React.useEffect(() => {
        if (finder === null) {
          publishFinderView(null)
          return
        }
        publishFinderView({
          sessionId: finder.sessionId,
          index: finder.stop ?? 0,
          total: finder.total ?? 0,
          query: finder.query,
          capped: finder.capped === true,
          originMode: finder.originMode ?? 'first',
          matchCase: finder.matchCase === true,
          wholeWord: finder.wholeWord === true,
          onPrev: () => stepFinder(-1),
          onNext: () => stepFinder(1),
          onOriginMode: setOriginMode,
          onMatchOption: setMatchOption,
          onEditKey: (direction, text) => {
            const trimmed = String(text ?? '').trim()
            if (trimmed === '' || trimmed !== finder.query) {
              void restartFinder(trimmed)
              return
            }
            stepFinder(direction === 'prev' ? -1 : 1)
          },
          onClose: closeFinder,
        })
      }, [finder, stepFinder, restartFinder, closeFinder, setOriginMode, setMatchOption])
      React.useEffect(() => () => publishFinderView(null), [])

      const styles = h('style', { key: 'ss-style' }, STYLE_SHEET)
      if (!visible) {
        return styles
      }

      const data = state.data
      const counters = data?.stats ?? stats
      const subtitle = counters !== undefined && counters !== null
        ? t('panel.stats', { sessions: counters.sessions ?? 0, documents: counters.documents ?? 0 })
        : t('panel.subtitle')

      return h(
        React.Fragment,
        null,
        styles,
        h(
          'div',
          {
            className: 'ss-root',
            onMouseDown: (event) => {
              if (panelRef.current !== null && !panelRef.current.contains(event.target)) setOpen(false)
            },
          },
          h(
            'div',
            {
              className: 'ss-panel',
              ref: panelRef,
              role: 'dialog',
              'aria-modal': true,
              'aria-label': t('panel.title'),
              onKeyDown,
            },
            h(
              'div',
              { className: 'ss-header' },
              h(
                'div',
                { className: 'ss-heading' },
                h('h2', { className: 'ss-title' }, t('panel.title')),
                h('div', { className: 'ss-subtitle', title: subtitle }, subtitle),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'ss-iconbutton',
                  onClick: () => setOpen(false),
                  'aria-label': t('panel.close'),
                  title: t('panel.close'),
                },
                h(CloseIcon, null),
              ),
            ),
            h(
              'div',
              { className: 'ss-searchrow' },
              h(
                'div',
                { className: 'ss-inputwrap' },
                h(SearchIcon, { size: 16 }),
                h('input', {
                  ref: inputRef,
                  className: 'ss-input',
                  type: 'text',
                  value: query,
                  placeholder: t('panel.placeholder'),
                  'aria-label': t('panel.placeholder'),
                  autoComplete: 'off',
                  spellCheck: false,
                  maxLength: 200,
                  onChange: (event) => setQuery(event.target.value),
                }),
                query !== ''
                  ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'ss-iconbutton ss-clearbutton',
                      onClick: () => {
                        setQuery('')
                        inputRef.current?.focus()
                        void runSearch('')
                      },
                      'aria-label': t('panel.clear'),
                      title: t('panel.clear'),
                    },
                    h(CloseIcon, null),
                  )
                  : null,
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'ss-button',
                  onClick: () => void runSearch(query),
                  disabled: query.trim() === '' || state.status === 'loading',
                },
                t('panel.search'),
              ),
            ),
            h(
              'div',
              { className: 'ss-filterrow' },
              // Scope first: it decides what the query is answering over.
              h('span', { className: 'ss-filterLabel' }, t('panel.scope.label')),
              h(
                'button',
                {
                  type: 'button',
                  className: 'ss-chip',
                  'aria-pressed': scopeMode === 'global',
                  onClick: () => {
                    setScopeMode('global')
                    if (submitted !== '') void runSearch(submitted, hideSubagents, 'global')
                  },
                },
                t('panel.scope.global'),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'ss-chip',
                  'aria-pressed': scopeMode === 'session',
                  disabled: currentId === null,
                  title: currentId === null ? t('panel.noCurrentSession') : '',
                  onClick: () => {
                    setScopeMode('session')
                    if (submitted !== '') void runSearch(submitted, hideSubagents, 'session')
                  },
                },
                t('panel.scope.session'),
              ),
              h('span', { className: 'ss-spacer' }),
              // A checkbox-style switch, applied on the host so counts agree.
              h(
                'label',
                { className: 'ss-switch' },
                h('input', {
                  type: 'checkbox',
                  checked: hideSubagents,
                  onChange: (changeEvent) => {
                    const next = changeEvent.target.checked
                    setHideSubagents(next)
                    if (submitted !== '') void runSearch(submitted, next)
                  },
                }),
                h('span', null, t('panel.hideSubagents')),
              ),
              h(
                'label',
                { className: 'ss-switch', title: t('panel.hoverSelect.hint') },
                h('input', {
                  type: 'checkbox',
                  checked: hoverSelect,
                  onChange: (changeEvent) => {
                    const next = changeEvent.target.checked
                    setHoverSelect(next)
                    writeHoverSelect(next)
                  },
                }),
                h('span', null, t('panel.hoverSelect')),
              ),
            ),
            data !== null
              ? h(
                'div',
                { className: 'ss-meta' },
                (data.matchedSessions ?? 0) === 1
                  ? t('panel.resultCount.one')
                  : t('panel.resultCount', { n: data.matchedSessions ?? 0 }),
                data.truncated === true ? ` · ${t('panel.truncated', { n: data.sessions.length })}` : '',
                (data.hiddenSubagents ?? 0) > 0
                  ? ` · ${t('panel.hiddenCount', { n: data.hiddenSubagents })}`
                  : '',
                (data.stats?.failures ?? 0) > 0
                  ? ` · ${t('panel.failedCount', { n: data.stats.failures })}`
                  : '',
              )
              : null,
            h(
              'div',
              // Two columns for a ready result set, a single centred block for every
              // other state; the list role only applies while rows really exist.
              {
                className: `ss-body${state.status === 'ready' && rows.length > 0 ? ' ss-columns' : ''}`,
                ref: listRef,
                'aria-label': state.status === 'ready' && rows.length > 0 ? t('panel.results.aria') : undefined,
              },
              state.status === 'loading'
                ? h(
                  'div',
                  { className: 'ss-state' },
                  state.coldStart === true || warm === 'building'
                    ? t('panel.loading.first')
                    : t('panel.loading'),
                )
                : state.status === 'error'
                  ? h(
                    'div',
                    { className: 'ss-state' },
                    h('div', { className: 'ss-stateTitle ss-error' }, t('panel.error', { message: state.error ?? '' })),
                    h(
                      'button',
                      { type: 'button', className: 'ss-chip', onClick: () => void runSearch(query) },
                      t('panel.retry'),
                    ),
                  )
                  : state.status === 'ready' && rows.length === 0
                    ? h(
                      'div',
                      { className: 'ss-state' },
                      h('div', { className: 'ss-stateTitle' }, t('panel.empty.noResults')),
                      h('div', null, t('panel.empty.noResultsHint')),
                    )
                    : state.status === 'ready'
                      ? h(
                        React.Fragment,
                        null,
                        h(
                          'div',
                          { className: 'ss-sessions', role: 'list', 'aria-label': t('panel.results.aria') },
                          rows.map((row, index) => h(SessionSummary, {
                            key: row.key,
                            entry: row.entry,
                            query: submitted,
                            selected: index === selectedIndex,
                            hoverSelect,
                            onSelect: () => setSelectedIndex(index),
                            onOpen: () => openSession(row.entry.session.sessionId, submitted),
                          })),
                        ),
                        activeRow === undefined
                          ? null
                          : h(SessionHits, {
                            entry: activeRow.entry,
                            query: submitted,
                            detail: details[activeRow.entry.session.sessionId]?.data,
                            detailState: details[activeRow.entry.session.sessionId]?.state ?? 'idle',
                            activeSeq,
                            onOpen: () => openSession(activeRow.entry.session.sessionId, submitted),
                            onLoadMore: () => void loadMore(activeRow.entry.session.sessionId),
                            // Open the session and land on the match's Turn, walking
                            // older history when that Turn is not loaded yet. The
                            // ordinal of the match inside its Turn is what makes the
                            // landing hit the clicked occurrence, not the Turn's first.
                            onHitOpen: (event) => {
                              setActiveSeq(event.seq)
                              const events = details[activeRow.entry.session.sessionId]?.data?.events ?? []
                              let ordinal = 0
                              for (const candidate of events) {
                                if (candidate.seq === event.seq) break
                                if (candidate.turn === event.turn) ordinal += 1
                              }
                              openSession(activeRow.entry.session.sessionId, submitted, event.turn, {
                                snippetIndex: ordinal,
                                snippet: event.snippet,
                              })
                            },
                            onCopyHit: (text) => {
                              clearNotice()
                              const revision = noticeRevisionRef.current
                              const opening = openRevision
                              void copyText(text).then((ok) => {
                                if (readOpen() && openRevision === opening && noticeRevisionRef.current === revision) {
                                  setNotice(ok ? t('panel.copied') : t('panel.copyFailed'))
                                }
                              })
                            },
                          }),
                      )
                      : h(
                        'div',
                        null,
                        h(
                          'div',
                          { className: 'ss-state' },
                          h('div', { className: 'ss-stateTitle' }, t('panel.empty.prompt')),
                          h('div', null, t('panel.empty.hint')),
                        ),
                        recent.length > 0
                          ? h(
                            'div',
                            { className: 'ss-recent' },
                            h('div', { className: 'ss-recentTitle' }, t('panel.recent.title')),
                            recent.map(session => h(
                              'button',
                              {
                                key: session.sessionId,
                                type: 'button',
                                className: 'ss-recentRow',
                                onClick: () => openSession(session.sessionId),
                                title: session.cwd ?? '',
                              },
                              h('span', { className: 'ss-recentName' }, session.title !== '' ? session.title : t('panel.untitled')),
                              session.live === true
                                ? h('span', { className: 'ss-badge ss-live' }, t('panel.live'))
                                : null,
                              h('span', { className: 'ss-recentMeta' }, formatTime(session.createdAt)),
                            )),
                          )
                          : null,
                      ),
            ),
            h(
              'div',
              { className: 'ss-footer' },
              notice !== ''
                ? h('span', { className: 'ss-error', role: 'status' }, notice)
                : h('span', null, rows.length > 0 ? t('panel.openHint') : t('panel.hint.keys')),
              h('span', { className: 'ss-spacer' }),
              h(
                'button',
                { type: 'button', className: 'ss-link', disabled: busy, onClick: () => void reindex() },
                busy ? t('panel.reindexing') : t('panel.reindex'),
              ),
            ),
          ),
        ),
      )
    }

    /** Opening chord as readable keycaps, read from the shortcut catalog when bound. */
    let shortcutKeys = 'Ctrl+Shift+F'

    /**
     * The current opening chord for tooltips and keycaps.
     * @returns {string} readable keys, or '' when the command is unbound.
     */
    function shortcutHint() {
      return shortcutKeys
    }

    /**
     * Row in the sidebar's More menu that opens (and closes) the panel.
     *
     * The row lives inside a menu, so it must look and behave like one: a
     * `menuitem` that closes the menu first. `onDismiss` is provided by the menu
     * owner; the panel itself opens through the shared store so the overlay sees it.
     */
    function PanelMenuAction(props) {
      const visible = React.useSyncExternalStore(subscribeOpen, readOpen, () => false)
      const onDismiss = typeof props?.onDismiss === 'function' ? props.onDismiss : () => {}
      return h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          className: 'ss-menuRow',
          onClick: () => {
            onDismiss()
            setOpen(!visible)
          },
          'aria-label': t('action.title'),
          'aria-haspopup': 'dialog',
          'aria-expanded': visible,
          'aria-keyshortcuts': 'Control+Shift+F',
          title: shortcutHint(),
        },
        h('span', { className: 'ss-menuIcon', 'aria-hidden': true }, h(SearchIcon, { size: 16 })),
        h('span', { className: 'ss-menuLabel' }, t('action.title')),
        shortcutHint() !== ''
          ? h('kbd', { className: 'ss-menuKbd' }, shortcutHint())
          : null,
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        contextRef.current = ctx

        // Copy: register the dictionaries, then read through the active locale.
        const locale = ctx.get('locale')
        if (locale !== undefined && typeof locale.register === 'function') {
          try {
            ctx.effect(() => locale.register(NS, 'zh', ZH), 'dsh-session-search: zh copy')
            ctx.effect(() => locale.register(NS, 'en', EN), 'dsh-session-search: en copy')
            if (typeof locale.bind === 'function') {
              const bound = locale.bind(NS)
              lookup = (key) => bound(key)
            }
          } catch (error) {
            console.warn('[dsh-session-search] locale registration failed', error)
          }
        }

        // Keyboard command: prefer the application shortcut registry so the
        // chord appears in Settings and follows the user's overrides; fall back
        // to a direct listener when that service is absent.
        let registeredShortcut = false
        const shortcuts = ctx.get('shortcuts')
        if (shortcuts !== undefined && typeof shortcuts.register === 'function') {
          try {
            const binding = { code: 'KeyF', modifiers: ['primary', 'shift'] }
            ctx.effect(() => shortcuts.register({
              id: NS,
              label: () => t('action.title'),
              aliases: ['search sessions', 'find in sessions', '搜索会话'],
              defaults: {
                'web:windows': binding,
                'web:macos': binding,
                'web:linux': binding,
                'desktop:windows': binding,
                'desktop:macos': binding,
                'desktop:linux': binding,
              },
              // A terminal keeps its own Ctrl+Shift+F; the command is offered
              // where the app owns the keystroke.
              regions: ['page', 'editable'],
              modals: [],
              resolve: () => ({ status: 'handled', run: () => setOpen(true) }),
            }), 'dsh-session-search: shortcut')
            registeredShortcut = true
            // Surface the user's own binding on the sidebar action, so the chord
            // is discoverable without opening Settings.
            if (shortcuts.catalog !== undefined && typeof shortcuts.catalog.subscribe === 'function') {
              ctx.effect(() => {
                const readKeys = () => {
                  try {
                    const entry = (shortcuts.catalog.getSnapshot() ?? []).find(row => row.id === NS)
                    if (entry !== undefined && Array.isArray(entry.keys) && entry.keys.length > 0) {
                      shortcutKeys = entry.keys.join('+')
                    }
                  } catch {
                    // Keep the default caption.
                  }
                }
                readKeys()
                return shortcuts.catalog.subscribe(readKeys)
              }, 'dsh-session-search: shortcut keys')
            }
          } catch (error) {
            console.warn('[dsh-session-search] shortcut registration failed', error)
          }
        }
        if (!registeredShortcut) {
          ctx.effect(() => {
            const onKey = (event) => {
              if (event.defaultPrevented || event.isComposing) return
              const modifier = event.ctrlKey || event.metaKey
              if (!modifier || !event.shiftKey || event.altKey) return
              if (typeof event.key !== 'string' || event.key.toLowerCase() !== 'f') return
              event.preventDefault()
              event.stopPropagation()
              setOpen(true)
            }
            window.addEventListener('keydown', onKey, true)
            return () => window.removeEventListener('keydown', onKey, true)
          }, 'dsh-session-search: fallback shortcut')
        }

        // The entry lives in the sidebar's More menu, not in the footer: the footer
        // belongs to primary navigation, and this is a lookup tool the reader reaches
        // for occasionally.
        ctx.slots.inject('sidebar.panellist.actions', () => ctx.slots.register({
          name: 'sidebar.panellist.actions',
          id: NS,
          order: 30,
          label: () => t('action.title'),
        }, PanelMenuAction))

        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: `${NS}:find-entry`,
          order: 10,
          label: () => t('finder.open'),
        }, FinderEntry))

        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: `${NS}:find-dock`,
          order: 40,
          label: () => t('finder.title'),
        }, FinderDock))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: NS,
          order: 60,
        }, GuardedPanel))
      },
    }
  },
})
