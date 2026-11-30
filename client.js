window.__ModuleLoader__.load({
  id: 'dsh-plugin-sync',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const NS = 'plugin-sync'
    // Mirrors API_PATH and API_REQUEST_HEADER in src/constants.js; this bundle
    // cannot import Host modules, so both copies change together.
    const API = '/dsh-plugin-sync/api'
    const API_HEADER = 'x-dsh-plugin-sync'
    const POLL_ACTIVE_MS = 900
    const POLL_IDLE_MS = 3000
    const TECHNICAL_DETAIL_MAX = 1600

    const EN = {
      nav: 'Plugin sync',
      title: 'Plugin sync',
      subtitle: 'Keep non-official plugins and their enabled state aligned across your computers through Nutstore WebDAV.',
      connectionTitle: 'Nutstore connection',
      connectionHint: 'The account is usually your Nutstore email. The password is a Nutstore application password, not your login password.',
      serverUrl: 'WebDAV server',
      account: 'Nutstore account',
      accountPlaceholder: 'name@example.com',
      password: 'Application password',
      passwordPlaceholder: 'Enter the application password',
      passwordConfigured: 'An application password is saved.',
      passwordMissing: 'No application password is saved yet.',
      manifestPath: 'Manifest path',
      credentialKey: 'Credential record key',
      saveConnection: 'Save connection',
      saving: 'Saving…',
      testConnection: 'Test connection',
      testing: 'Testing…',
      clearPassword: 'Clear application password',
      confirmClearPassword: 'Confirm clear password',
      connectionOk: 'Connected. Manifest {manifest}.',
      manifestPresent: 'found ({count} plugins)',
      manifestAbsent: 'not created yet',
      connectionFailed: 'Connection test failed',
      credentialNotice: 'The application password is stored in the DSH credential store; the DSH credential file itself is plain YAML. Generate a dedicated application password for this plugin so you can revoke it without affecting other apps.',
      appPasswordHelp: 'Nutstore: Account information → Security options → Third-party app management. Revoking a password invalidates it immediately.',
      credentialPathLabel: 'Credential file',
      optionsTitle: 'Sync behavior',
      autoPull: 'Pull after sign-in',
      autoPullHint: 'Read the cloud manifest after DSH sign-in and on startup.',
      autoInstall: 'Install missing portable plugins',
      autoInstallHint: 'Only npm and GitHub sources are installed automatically. Local paths and tarballs are shown as manual items.',
      disableLocalOnly: 'Disable local-only plugins after the first sync',
      disableLocalOnlyHint: 'Disabling keeps the package installed. You can re-enable it here or upload it to the cloud. The first-sync guide never disables anything.',
      alignEnabled: 'Apply the cloud enabled state',
      alignEnabledHint: 'For an installed plugin with the same version, the cloud value wins. Version differences are only reported, never upgraded.',
      saveOptions: 'Save behavior',
      optionsSaved: 'Sync behavior saved.',
      firstRunTitle: 'First sync on this computer',
      firstRunBody: 'The cloud manifest is empty. Browse the non-official plugins installed here, select the ones you want to record, and upload them before strict alignment starts. Nothing is disabled during this step.',
      firstRunSelectAll: 'Select all uploadable plugins',
      firstRunBrowse: 'Browse local plugins',
      cloudTitle: 'Recorded in the cloud',
      cloudEmpty: 'The cloud manifest has no recorded plugins yet.',
      cloudCount: '{count} recorded',
      cloudNotFetched: 'Not fetched yet',
      cloudFetchedAt: 'Fetched {time}',
      cloudUpdatedAt: 'Cloud updated {time}',
      refreshCloud: 'Refresh from cloud',
      pullNow: 'Pull and align now',
      lastSync: 'Last sync',
      neverSynced: 'No sync has run yet.',
      jobRunning: 'Sync running',
      jobFinished: 'Sync finished',
      jobPartial: 'Sync completed with issues',
      jobFailed: 'Sync failed',
      localTitle: 'Installed here, not recorded',
      localEmpty: 'Every uploadable local plugin is already recorded in the cloud.',
      localInventoryError: 'The local plugin inventory could not be read: {message}',
      localWarnings: 'Local inventory warnings',
      selectAll: 'Select all',
      clearSelection: 'Clear selection',
      uploadSelected: 'Upload selected',
      uploadState: 'Upload state',
      uploadConfirmTitle: 'Confirm upload',
      uploadConfirmBody: 'This upload will add or update {count} plugin(s) in the cloud.',
      uploadConfirmHint: 'Only the selected plugins change. Other cloud records stay untouched. The upload reads each plugin’s current enabled state.',
      confirmUpload: 'Confirm upload',
      cancel: 'Cancel',
      synced: 'Synced',
      localOnly: 'Local only',
      localOnlyMachine: 'Local only (machine-bound)',
      cloudOnly: 'Cloud only',
      versionMismatch: 'Version mismatch',
      manual: 'Manual handling',
      pendingReview: 'Needs manual review',
      official: 'Official',
      enabled: 'Enabled',
      disabled: 'Disabled',
      cloudState: 'Cloud',
      localState: 'Local',
      versionLocal: 'Local {version}',
      versionCloud: 'Cloud {version}',
      versionLocalNewer: 'The local version is higher; pulling updates the cloud version.',
      versionLocalOlder: 'The local version is lower. Upgrade to the latest published version, not to the cloud version.',
      updateCloudVersion: 'Update cloud version',
      upgradeToLatest: 'Upgrade to latest',
      syncVersionDone: 'Cloud version updated: {from} → {to}.',
      upgradeDone: 'Upgraded {name} from {from} to {to}.',
      cloudVersionUpdateFailed: 'The local upgrade succeeded, but the cloud version could not be updated: {message}',
      summaryCloudUpdated: '{count} cloud versions updated',
      name: 'Plugin',
      version: 'Version',
      status: 'Status',
      portability: 'Portability',
      actions: 'Actions',
      portable: 'Portable',
      machineBound: 'Machine-bound',
      remove: 'Remove from cloud',
      confirmRemove: 'Confirm remove',
      removeHint: 'This only deletes the cloud record; the local plugin stays installed.',
      officialReviewHint: 'The package uses the @deepseek-ai/ scope but is not in any official bundle list. It is shown for manual review and never enters an automatic upload, install, or disable path.',
      versionMismatchHint: 'Installed and cloud versions differ. This plugin is not upgraded automatically.',
      cloudOnlyHint: 'This plugin exists in the cloud but not here. A pull installs portable sources automatically.',
      manualHint: 'This source is machine-bound or automatic install is off, so it needs manual handling.',
      localOnlyHint: 'Installed here but absent from the cloud manifest. After the first sync it is disabled rather than uninstalled, unless you record it.',
      restartHint: 'A newly installed plugin may need a DSH profile restart before it loads completely.',
      accountSignedIn: 'DSH account: signed in',
      accountSignedOut: 'DSH account: signed out',
      accountUnknown: 'DSH account: unknown',
      autoPullOff: 'Automatic pull is off',
      autoPullSkippedNoAccount: 'Automatic pull is waiting for the Nutstore account.',
      autoPullSkippedNoPassword: 'Automatic pull is waiting for the application password.',
      error: 'Error',
      errorBody: 'The operation failed. The technical message is under “Show details”.',
      retry: 'Retry',
      loading: 'Loading sync state…',
      loadFailed: 'Cannot load the plugin sync state.',
      notConfigured: 'Configure the Nutstore connection first.',
      authFailedTitle: 'Nutstore authentication failed',
      authFailedBody: 'Check the account email and application password. If the password was revoked, generate a new application password and save it here.',
      updatePassword: 'Update application password',
      networkFailedTitle: 'Nutstore is unreachable',
      networkFailedBody: 'Check the network, proxy, and the WebDAV server address, then retry.',
      credentialStorageLabel: 'Credential storage',
      stateFile: 'Sync state file',
      profileLabel: 'Profile',
      cloudProfileHint: 'Cloud profile hint',
      schemaVersion: 'Manifest schema',
      warnings: 'Warnings',
      errorCode: 'Error code',
      showDetails: 'Show details',
      hideDetails: 'Hide details',
      selectionCount: '{count} selected',
      uploadableCount: '{count} uploadable',
      stepResolve: 'Resolve credentials',
      stepFetch: 'Read cloud manifest',
      stepTest: 'Test WebDAV connection',
      stepWrite: 'Write cloud manifest',
      stepInstall: 'Install {name}',
      stepAlign: 'Align {name}',
      stepDisable: 'Disable local-only {name}',
      summaryInstalled: '{count} installed',
      summaryAligned: '{count} aligned',
      summaryDisabled: '{count} disabled',
      summaryMismatch: '{count} version mismatch',
      summaryManual: '{count} manual',
      summaryReview: '{count} need review',
      summaryFailed: '{count} failed',
      restartRequired: 'Restart the DSH profile to finish loading newly installed plugins.',
      firstRunNeeded: 'Cloud manifest is empty. Upload a first batch before strict alignment.',
      stepStatus: 'Step status',
      noSteps: 'No steps reported yet.',
      syncNowHint: 'Pulling applies the cloud enabled state and installs missing portable plugins. It never upgrades an installed plugin automatically.',
      goConnection: 'Go to connection settings',
      appPasswordOnly: 'Use an application password, never the Nutstore login password.',
      officialUnavailable: 'The official bundle list could not be loaded. Scoped @deepseek-ai/ packages are shown as “Needs manual review” and never enter automatic flows.',
      uploadSucceeded: 'Uploaded {count} plugin(s).',
      removedFromCloud: 'Removed {count} cloud record(s).',
      toggleNeedsUpload: 'The local state changed. Upload this plugin to record the new state in the cloud.',
      cloudEnabledLabel: 'Cloud: {state}',
      localEnabledLabel: 'Local: {state}',
      details: 'Details',
      source: 'Source',
      unknown: 'Unknown',
    }

    const ZH = {
      nav: '插件同步',
      title: '插件同步',
      subtitle: '通过坚果云 WebDAV，让多台电脑上的非官方插件及其启用状态保持一致。',
      connectionTitle: '坚果云连接',
      connectionHint: '账号通常是坚果云邮箱；密码是坚果云应用密码，不是登录密码。',
      serverUrl: 'WebDAV 服务器',
      account: '坚果云账号',
      accountPlaceholder: 'name@example.com',
      password: '应用密码',
      passwordPlaceholder: '输入应用密码',
      passwordConfigured: '已保存应用密码。',
      passwordMissing: '尚未保存应用密码。',
      manifestPath: '清单路径',
      credentialKey: '凭据记录键',
      saveConnection: '保存连接',
      saving: '保存中…',
      testConnection: '测试连接',
      testing: '测试中…',
      clearPassword: '清除应用密码',
      confirmClearPassword: '确认清除密码',
      connectionOk: '连接成功。云端清单{manifest}。',
      manifestPresent: '已存在（{count} 个插件）',
      manifestAbsent: '尚未创建',
      connectionFailed: '连接测试失败',
      credentialNotice: '应用密码保存在 DSH 凭据库中；DSH 凭据文件本身是明文 YAML。建议为本插件单独生成一个应用密码，撤销时不会影响其他应用。',
      appPasswordHelp: '坚果云生成路径：账户信息 → 安全选项 → 第三方应用管理。撤销后旧密码立即失效。',
      credentialPathLabel: '凭据文件',
      optionsTitle: '同步行为',
      autoPull: '登录后自动拉取',
      autoPullHint: 'DSH 登录成功后以及启动时读取云端清单。',
      autoInstall: '自动安装缺失的可移植插件',
      autoInstallHint: '只自动安装 npm 和 GitHub 来源；本地路径和 tarball 会列为需手动处理。',
      disableLocalOnly: '首次同步后禁用仅本地插件',
      disableLocalOnlyHint: '禁用会保留安装，不会卸载。可在此重新启用或上传到云端。首次同步引导阶段不会禁用任何插件。',
      alignEnabled: '应用云端启用状态',
      alignEnabledHint: '已安装且版本相同时，以云端 enabled 为准。版本不同只提示，不自动升级。',
      saveOptions: '保存行为设置',
      optionsSaved: '同步行为已保存。',
      firstRunTitle: '这台电脑首次同步',
      firstRunBody: '云端清单还是空的。请先浏览本机已安装的非官方插件，勾选要记录到云端的项目并上传，再进入严格对齐。此步骤不会禁用任何插件。',
      firstRunSelectAll: '选择全部可上传插件',
      firstRunBrowse: '浏览本地插件',
      cloudTitle: '云端已记录',
      cloudEmpty: '云端清单还没有记录任何插件。',
      cloudCount: '已记录 {count} 个',
      cloudNotFetched: '尚未拉取',
      cloudFetchedAt: '拉取于 {time}',
      cloudUpdatedAt: '云端更新于 {time}',
      refreshCloud: '从云端刷新',
      pullNow: '立即拉取并对齐',
      lastSync: '最近一次同步',
      neverSynced: '尚未执行同步。',
      jobRunning: '正在同步',
      jobFinished: '同步完成',
      jobPartial: '同步完成，但有失败项',
      jobFailed: '同步失败',
      localTitle: '本机已安装、云端未记录',
      localEmpty: '所有可上传的本地插件都已记录到云端。',
      localInventoryError: '无法读取本机插件清单：{message}',
      localWarnings: '本机清单提示',
      selectAll: '全选',
      clearSelection: '清空选择',
      uploadSelected: '上传选中项',
      uploadState: '上传状态',
      uploadConfirmTitle: '确认上传',
      uploadConfirmBody: '本次将新增/更新 {count} 个插件到云端。',
      uploadConfirmHint: '只会改变选中的插件，云端其他旧记录保持不动。上传时会读取每个插件当前的实际启用状态。',
      confirmUpload: '确认上传',
      cancel: '取消',
      synced: '已同步',
      localOnly: '仅本地',
      localOnlyMachine: '仅本地（本机专用）',
      cloudOnly: '仅云端',
      versionMismatch: '版本不一致',
      manual: '需手动处理',
      pendingReview: '待人工确认',
      official: '官方',
      enabled: '启用',
      disabled: '禁用',
      cloudState: '云端',
      localState: '本地',
      versionLocal: '本机 {version}',
      versionCloud: '云端 {version}',
      versionLocalNewer: '本机版本更高；拉取时会自动更新云端版本。',
      versionLocalOlder: '本机版本较低；可一键升级到已发布的最新版，而不是云端版本号。',
      updateCloudVersion: '更新云端版本',
      upgradeToLatest: '升级到最新版',
      syncVersionDone: '云端版本已更新：{from} → {to}。',
      upgradeDone: '已把 {name} 从 {from} 升级到 {to}。',
      cloudVersionUpdateFailed: '本机升级成功，但云端版本更新失败：{message}',
      summaryCloudUpdated: '已更新 {count} 个云端版本',
      name: '插件',
      version: '版本',
      status: '状态',
      portability: '可移植性',
      actions: '操作',
      portable: '可移植',
      machineBound: '本机专用',
      remove: '从云端移除',
      confirmRemove: '确认移除',
      removeHint: '只删除云端记录，本机插件仍保留安装。',
      officialReviewHint: '包名使用 @deepseek-ai/ 前缀，但未命中任何官方列表。以灰色展示，供人工确认，不会进入自动上传、安装或禁用流程。',
      versionMismatchHint: '本机与云端版本不同。此插件不会自动升级。',
      cloudOnlyHint: '云端有此插件、本机没有。拉取时会自动安装可移植来源。',
      manualHint: '来源为本机专用，或自动安装已关闭，需要手动处理。',
      localOnlyHint: '本机已安装但云端清单中没有。首次同步后会被禁用而非卸载，除非你将它记录到云端。',
      restartHint: '新安装的插件可能需要重启 DSH profile 才能完全加载。',
      accountSignedIn: 'DSH 账号：已登录',
      accountSignedOut: 'DSH 账号：未登录',
      accountUnknown: 'DSH 账号：未知',
      autoPullOff: '自动拉取已关闭',
      autoPullSkippedNoAccount: '自动拉取等待配置坚果云账号。',
      autoPullSkippedNoPassword: '自动拉取等待配置应用密码。',
      error: '错误',
      errorBody: '操作失败，技术信息见“显示详情”。',
      retry: '重试',
      loading: '正在加载同步状态…',
      loadFailed: '无法加载插件同步状态。',
      notConfigured: '请先配置坚果云连接。',
      authFailedTitle: '坚果云认证失败',
      authFailedBody: '请检查账号邮箱与应用密码。若应用密码已被撤销，请重新生成一个应用密码并在此保存。',
      updatePassword: '更新应用密码',
      networkFailedTitle: '无法连接坚果云',
      networkFailedBody: '请检查网络、代理和 WebDAV 服务器地址后重试。',
      credentialStorageLabel: '凭据存储位置',
      stateFile: '同步状态文件',
      profileLabel: 'Profile',
      cloudProfileHint: '云端 profile 提示',
      schemaVersion: '清单版本',
      warnings: '提示',
      errorCode: '错误代码',
      showDetails: '显示详情',
      hideDetails: '隐藏详情',
      selectionCount: '已选 {count} 个',
      uploadableCount: '{count} 个可上传',
      stepResolve: '解析凭据',
      stepFetch: '读取云端清单',
      stepTest: '测试 WebDAV 连接',
      stepWrite: '写入云端清单',
      stepInstall: '安装 {name}',
      stepAlign: '对齐 {name}',
      stepDisable: '禁用仅本地插件 {name}',
      summaryInstalled: '已安装 {count} 个',
      summaryAligned: '已对齐 {count} 个',
      summaryDisabled: '已禁用 {count} 个',
      summaryMismatch: '版本不一致 {count} 个',
      summaryManual: '需手动 {count} 个',
      summaryReview: '待确认 {count} 个',
      summaryFailed: '失败 {count} 个',
      restartRequired: '请重启 DSH profile，让新安装的插件完全加载。',
      firstRunNeeded: '云端清单为空。请先上传第一批插件，再进入严格对齐。',
      stepStatus: '步骤状态',
      noSteps: '尚无步骤信息。',
      syncNowHint: '拉取会应用云端 enabled 状态并安装缺失的可移植插件，但不会自动升级已安装插件。',
      goConnection: '前往连接设置',
      appPasswordOnly: '请使用应用密码，不要使用坚果云登录密码。',
      officialUnavailable: '官方插件列表加载失败。带 @deepseek-ai/ scope 的包会显示为「待人工确认」，不会进入任何自动流程。',
      uploadSucceeded: '已上传 {count} 个插件。',
      removedFromCloud: '已从云端移除 {count} 条记录。',
      toggleNeedsUpload: '本地状态已改变。请上传该插件，把新状态记录到云端。',
      cloudEnabledLabel: '云端：{state}',
      localEnabledLabel: '本地：{state}',
      details: '详情',
      source: '来源',
      unknown: '未知',
    }

    const DICTS = { en: EN, zh: ZH }

    function format(template, vars) {
      if (!vars) return template
      return template.replace(/\{(\w+)\}/g, (_, key) => (vars[key] === undefined ? `{${key}}` : String(vars[key])))
    }

    function useT(ctx) {
      const [revision, setRevision] = useState(0)
      useEffect(() => ctx.locale.subscribe(() => setRevision(value => value + 1)), [ctx])
      const active = ctx.locale.getSnapshot().active || 'en'
      const dict = active.startsWith('zh') ? DICTS.zh : DICTS.en
      return useCallback((key, vars) => format(dict[key] || EN[key] || key, vars), [dict, revision])
    }

    function statusTone(status) {
      switch (status) {
        case 'synced': return 'success'
        case 'version-mismatch':
        case 'manual': return 'warn'
        case 'pending-review': return 'muted'
        case 'cloud-only': return 'info'
        default: return 'idle'
      }
    }

    function statusLabel(t, status) {
      switch (status) {
        case 'synced': return t('synced')
        case 'local-only': return t('localOnly')
        case 'local-only-machine': return t('localOnlyMachine')
        case 'cloud-only': return t('cloudOnly')
        case 'version-mismatch': return t('versionMismatch')
        case 'manual': return t('manual')
        case 'pending-review': return t('pendingReview')
        default: return t('unknown')
      }
    }

    function statusHint(t, status) {
      switch (status) {
        case 'version-mismatch': return t('versionMismatchHint')
        case 'cloud-only': return t('cloudOnlyHint')
        case 'manual': return t('manualHint')
        case 'pending-review': return t('officialReviewHint')
        case 'local-only':
        case 'local-only-machine': return t('localOnlyHint')
        default: return ''
      }
    }

    function Badge({ tone = 'idle', children }) {
      return h('span', { className: `ps-badge ps-badge--${tone}` }, children)
    }

    function Toggle({ checked, disabled, label, onChange }) {
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': checked ? 'true' : 'false',
        'aria-label': label,
        className: `ps-switch${checked ? ' ps-switch--on' : ''}`,
        disabled,
        onClick: () => onChange(!checked),
      }, h('span', { className: 'ps-switch-thumb', 'aria-hidden': 'true' }))
    }

    function SmallButton({ children, onClick, disabled, tone = 'plain', type = 'button' }) {
      return h('button', {
        type,
        className: `ps-button ps-button--${tone}`,
        onClick,
        disabled,
      }, children)
    }

    function timeText(value) {
      if (!value) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      return date.toLocaleString()
    }

    function stepLabel(t, id) {
      if (id === 'resolve-credentials') return t('stepResolve')
      if (id === 'fetch-manifest') return t('stepFetch')
      if (id === 'test-connection') return t('stepTest')
      if (id === 'write-manifest') return t('stepWrite')
      const install = /^install:(.+)$/.exec(id)
      if (install) return t('stepInstall', { name: install[1] })
      const align = /^align:(.+)$/.exec(id)
      if (align) return t('stepAlign', { name: align[1] })
      const disable = /^disable:(.+)$/.exec(id)
      if (disable) return t('stepDisable', { name: disable[1] })
      return id
    }

    function errorKind(code) {
      if (code === 'auth-failed' || code === 'auth-missing') return 'auth'
      if (code === 'network' || code === 'timeout' || code === 'server-error') return 'network'
      return 'other'
    }

    function ErrorBox({ t, error, onUpdatePassword, onRetry }) {
      if (!error) return null
      const kind = errorKind(error.code)
      const title = kind === 'auth' ? t('authFailedTitle') : kind === 'network' ? t('networkFailedTitle') : t('error')
      const body = kind === 'auth' ? t('authFailedBody') : kind === 'network' ? t('networkFailedBody') : t('errorBody')
      const technical = [error.message, error.detail].filter(Boolean).map(String).join('\n')
      return h('div', { className: 'ps-alert ps-alert--error', role: 'alert' },
        h('div', { className: 'ps-alert-title' }, title),
        h('div', { className: 'ps-alert-body' }, body),
        error.code ? h('div', { className: 'ps-meta' }, `${t('errorCode')}: ${error.code}`) : null,
        technical ? h('details', { className: 'ps-details' },
          h('summary', null, t('showDetails')),
          h('pre', null, technical.slice(0, TECHNICAL_DETAIL_MAX)),
        ) : null,
        h('div', { className: 'ps-row-actions' },
          kind === 'auth' ? h(SmallButton, { onClick: onUpdatePassword, tone: 'warn' }, t('updatePassword')) : null,
          onRetry ? h(SmallButton, { onClick: onRetry }, t('retry')) : null,
        ),
      )
    }

    function SummaryChips({ t, summary }) {
      if (!summary) return null
      const chips = []
      if (summary.installed?.length) chips.push([t('summaryInstalled', { count: summary.installed.length }), 'success'])
      if (summary.aligned?.length) chips.push([t('summaryAligned', { count: summary.aligned.length }), 'info'])
      if (summary.disabled?.length) chips.push([t('summaryDisabled', { count: summary.disabled.length }), 'idle'])
      if (summary.cloudUpdated?.length) chips.push([t('summaryCloudUpdated', { count: summary.cloudUpdated.length }), 'success'])
      if (summary.versionMismatch?.length) chips.push([t('summaryMismatch', { count: summary.versionMismatch.length }), 'warn'])
      if (summary.manual?.length) chips.push([t('summaryManual', { count: summary.manual.length }), 'warn'])
      if (summary.pendingReview?.length) chips.push([t('summaryReview', { count: summary.pendingReview.length }), 'muted'])
      if (summary.failed?.length) chips.push([t('summaryFailed', { count: summary.failed.length }), 'error'])
      if (chips.length === 0) return null
      return h('div', { className: 'ps-chips' }, chips.map(([label, tone]) => h(Badge, { key: label, tone }, label)))
    }

    function makeSection(ctx) {
      function PluginSyncSection() {
        const t = useT(ctx)
        const [data, setData] = useState(null)
        const [loadError, setLoadError] = useState(null)
        const [loading, setLoading] = useState(true)
        const [busy, setBusy] = useState('')
        const [actionError, setActionError] = useState(null)
        const [testResult, setTestResult] = useState(null)
        const [draft, setDraft] = useState({ serverUrl: '', account: '', password: '', manifestPath: '', credentialKey: '' })
        const [options, setOptions] = useState({ autoPull: true, autoInstall: true, disableLocalOnly: true, alignEnabled: true })
        const [selected, setSelected] = useState([])
        const [pendingUpload, setPendingUpload] = useState([])
        const [confirmUpload, setConfirmUpload] = useState(false)
        const [removeName, setRemoveName] = useState('')
        const [confirmClearPassword, setConfirmClearPassword] = useState(false)
        const [showOptions, setShowOptions] = useState(false)
        const initialized = useRef(false)
        const polling = useRef(false)
        const localRef = useRef(null)
        const passwordRef = useRef(null)
        const confirmRef = useRef(null)
        const mounted = useRef(true)
        useEffect(() => () => { mounted.current = false }, [])

        const applyData = useCallback((next) => {
          if (!mounted.current || !next) return
          setData(next)
          if (!initialized.current) {
            initialized.current = true
            setDraft({
              serverUrl: next.config?.serverUrl || '',
              account: next.config?.account || '',
              password: '',
              manifestPath: next.config?.manifestPath || '',
              credentialKey: next.config?.credentialKey || '',
            })
            setOptions({
              autoPull: next.config?.autoPull !== false,
              autoInstall: next.config?.autoInstall !== false,
              disableLocalOnly: next.config?.disableLocalOnly !== false,
              alignEnabled: next.config?.alignEnabled !== false,
            })
          }
        }, [])

        const loadState = useCallback(async (quiet = false) => {
          if (!quiet) setLoading(true)
          try {
            const response = await fetch(API, { method: 'GET', headers: { Accept: 'application/json' }, cache: 'no-store' })
            const json = await response.json().catch(() => null)
            if (!response.ok || !json?.ok) {
              throw Object.assign(new Error(json?.error?.message || `HTTP ${response.status}`), {
                code: json?.error?.code || 'http-error',
                detail: json?.error?.detail,
              })
            }
            applyData(json.data)
            setLoadError(null)
          } catch (error) {
            if (!mounted.current) return
            setLoadError({ code: error.code || 'network', message: error.message || String(error), detail: error.detail })
          } finally {
            if (!quiet && mounted.current) setLoading(false)
          }
        }, [applyData])

        useEffect(() => {
          void loadState(false)
        }, [loadState])

        useEffect(() => {
          if (data?.job?.status !== 'running' || polling.current) return
          polling.current = true
          const timer = setInterval(() => {
            void loadState(true).finally(() => {
              // The next render sees the new status and stops this loop.
            })
          }, POLL_ACTIVE_MS)
          return () => {
            polling.current = false
            clearInterval(timer)
          }
        }, [data?.job?.status, loadState])

        // Auto-pull can start while this page is idle. A slow poll discovers
        // that job and then hands over to the faster progress loop above.
        useEffect(() => {
          if (data?.job?.status === 'running') return
          const timer = setInterval(() => {
            if (!polling.current) void loadState(true)
          }, POLL_IDLE_MS)
          return () => clearInterval(timer)
        }, [data?.job?.status, loadState])

        useEffect(() => {
          if (!data?.candidates || selected.length === 0) return
          const allowed = new Set((data.rows || [])
            .filter(row => !row.hasCloud && row.status === 'local-only')
            .map(row => row.name))
          const filtered = selected.filter(name => allowed.has(name))
          if (filtered.length !== selected.length) setSelected(filtered)
        }, [data?.candidates, selected])

        useEffect(() => {
          if (confirmUpload) confirmRef.current?.focus()
        }, [confirmUpload])

        const call = useCallback(async (action, payload = {}) => {
          setActionError(null)
          const response = await fetch(API, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              [API_HEADER]: '1',
            },
            body: JSON.stringify({ action, payload }),
          })
          const json = await response.json().catch(() => null)
          if (!response.ok || !json?.ok) {
            throw Object.assign(new Error(json?.error?.message || `HTTP ${response.status}`), {
              code: json?.error?.code || 'http-error',
              detail: json?.error?.detail,
            })
          }
          return json.data
        }, [])

        const runDirect = useCallback(async (key, operation) => {
          setBusy(key)
          setActionError(null)
          try {
            const result = await operation()
            return result
          } catch (error) {
            setActionError({ code: error.code || 'internal-error', message: error.message || String(error), detail: error.detail })
            return null
          } finally {
            if (mounted.current) setBusy('')
          }
        }, [])

        const saveConnection = () => runDirect('save-connection', async () => {
          const next = await call('save-connection', {
            serverUrl: draft.serverUrl,
            account: draft.account,
            password: draft.password,
            manifestPath: draft.manifestPath,
            credentialKey: draft.credentialKey,
          })
          setTestResult(null)
          applyData(next)
          setDraft(prev => ({ ...prev, password: '' }))
          return next
        })

        const testConnection = () => runDirect('test-connection', async () => {
          setTestResult(null)
          const result = await call('test-connection', {
            serverUrl: draft.serverUrl,
            account: draft.account,
            password: draft.password,
            manifestPath: draft.manifestPath,
          })
          setTestResult(result.result)
          applyData(result.state)
          return result
        })

        const saveOptions = () => runDirect('save-options', async () => {
          const next = await call('save-options', options)
          applyData(next)
          return next
        })

        const startJob = useCallback(async (action, payload = {}) => {
          setBusy(action)
          setActionError(null)
          try {
            const job = await call(action, payload)
            setData(prev => prev ? { ...prev, job: { ...job, steps: [], status: 'running' } } : prev)
          } catch (error) {
            setActionError({ code: error.code || 'internal-error', message: error.message || String(error), detail: error.detail })
          } finally {
            if (mounted.current) setBusy('')
          }
        }, [call])

        const retryLast = useCallback(() => {
          const saved = data?.lastSync?.summary?.retry
          const last = data?.job || null
          const kind = saved?.kind || last?.kind || data?.lastSync?.kind
          const payload = saved?.payload || last?.payload || {}
          if (kind === 'refresh') return startJob('refresh')
          if (kind === 'push') {
            const names = payload.names?.length
              ? payload.names
              : [...(data?.lastSync?.summary?.added || []), ...(data?.lastSync?.summary?.updated || [])]
            return names.length ? startJob('push', { names }) : startJob('pull')
          }
          if (kind === 'remove') {
            const names = payload.names?.length ? payload.names : (data?.lastSync?.summary?.removed || [])
            return names.length ? startJob('remove', { names }) : startJob('pull')
          }
          if (kind === 'sync-version' || kind === 'upgrade') {
            const name = payload.name || data?.lastSync?.summary?.name
            return name ? startJob(kind, { name }) : startJob('pull')
          }
          return startJob('pull')
        }, [data?.job, data?.lastSync, startJob])

        const toggleEnabled = (name, enabled) => runDirect(`toggle:${name}`, async () => {
          const result = await call('set-enabled', { name, enabled })
          applyData(result.state)
          return result
        })

        const beginUpload = (names = selected) => {
          if (names.length === 0) return
          setPendingUpload([...new Set(names)])
          setConfirmUpload(true)
        }

        const confirmUploadNow = async () => {
          const names = [...pendingUpload]
          if (names.length === 0) return
          await runDirect('push', async () => {
            const job = await call('push', { names })
            setConfirmUpload(false)
            setPendingUpload([])
            setSelected([])
            setData(prev => prev ? { ...prev, job: { ...job, steps: [], status: 'running' } } : prev)
            return job
          })
        }

        const removeFromCloud = async (name) => {
          if (removeName !== name) {
            setRemoveName(name)
            return
          }
          setRemoveName('')
          await runDirect(`remove:${name}`, async () => {
            const job = await call('remove', { names: [name] })
            setData(prev => prev ? { ...prev, job: { ...job, steps: [], status: 'running' } } : prev)
            return job
          })
        }

        const focusPassword = () => {
          setShowOptions(false)
          passwordRef.current?.focus()
          passwordRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }

        if (loading && !data) {
          return h('section', { className: 'ps-section', 'aria-busy': 'true' },
            h('h2', { className: 'ps-title' }, t('title')),
            h('p', { className: 'ps-subtitle' }, t('loading')),
          )
        }

        if (loadError && !data) {
          return h('section', { className: 'ps-section' },
            h('h2', { className: 'ps-title' }, t('title')),
            h(ErrorBox, { t, error: loadError, onRetry: () => void loadState(false) }),
          )
        }

        const rows = data?.rows || []
        const candidates = data?.candidates || []
        const cloudRows = rows.filter(row => row.hasCloud && row.status !== 'official')
        const localRows = rows.filter(row => !row.hasCloud && row.status !== 'official')
        // Select-all must only cover rows with a visible checkbox. `candidates`
        // also contains already-synced plugins, whose state is uploaded from
        // the cloud table's per-row action.
        const visibleCandidates = candidates.filter(candidate => localRows.some(row => (
          row.name === candidate.name && row.status === 'local-only'
        )))
        const uploadableNames = new Set(visibleCandidates.map(candidate => candidate.name))
        const selectedCount = selected.length
        const job = data.job
        const jobRunning = job?.status === 'running'
        const lastSummary = job?.result?.summary || data.lastSync?.summary
        const failedList = lastSummary?.failed || []
        const jobError = job?.error
        const persistedError = !job && data.lastSync?.summary?.error ? data.lastSync.summary.error : null
        const effectiveError = actionError || jobError || persistedError
        const cloud = data.cloud || {}
        const credentialConfigured = data.credential?.configured === true
        const connectionReady = Boolean(data.config?.account) && credentialConfigured
        const accountStatus = data.accountStatus
        const autoSkipped = data.autoPull?.skippedReason

        return h('section', { className: 'ps-section' },
          h('style', null, CSS),
          h('header', { className: 'ps-header' },
            h('div', null,
              h('h2', { className: 'ps-title' }, t('title')),
              h('p', { className: 'ps-subtitle' }, t('subtitle')),
            ),
            h('div', { className: 'ps-header-status' },
              h(Badge, { tone: accountStatus === 'signed-in' ? 'success' : accountStatus === 'signed-out' ? 'warn' : 'idle' },
                accountStatus === 'signed-in' ? t('accountSignedIn') : accountStatus === 'signed-out' ? t('accountSignedOut') : t('accountUnknown')),
              h(Badge, { tone: data.autoPull?.enabled ? 'idle' : 'muted' }, data.autoPull?.enabled ? t('autoPull') : t('autoPullOff')),
            ),
          ),

          effectiveError ? h(ErrorBox, { t, error: effectiveError, onUpdatePassword: focusPassword, onRetry: (jobError || persistedError) ? retryLast : null }) : null,
          loadError && data ? h(ErrorBox, { t, error: loadError, onRetry: () => void loadState(false) }) : null,

          confirmUpload ? h('div', { className: 'ps-confirm', role: 'group', 'aria-label': t('uploadConfirmTitle'), tabIndex: -1, ref: confirmRef },
            h('div', { className: 'ps-confirm-title' }, t('uploadConfirmTitle')),
            h('div', null, t('uploadConfirmBody', { count: pendingUpload.length })),
            h('div', { className: 'ps-meta' }, t('uploadConfirmHint')),
            h('div', { className: 'ps-row-actions' },
              h(SmallButton, { onClick: confirmUploadNow, tone: 'primary', disabled: Boolean(busy) }, t('confirmUpload')),
              h(SmallButton, { onClick: () => { setConfirmUpload(false); setPendingUpload([]) } }, t('cancel')),
            ),
          ) : null,

          h('div', { className: 'ps-grid' },
            h('div', { className: 'ps-card' },
              h('div', { className: 'ps-card-head' },
                h('h3', null, t('connectionTitle')),
                h('span', { className: 'ps-muted' }, credentialConfigured ? t('passwordConfigured') : t('passwordMissing')),
              ),
              h('p', { className: 'ps-card-hint' }, t('connectionHint')),
              !connectionReady ? h('p', { className: 'ps-note ps-note--warn' }, t('notConfigured')) : null,
              h('div', { className: 'ps-form' },
                field(t('serverUrl'), h('input', {
                  type: 'url', value: draft.serverUrl, spellCheck: false,
                  onChange: event => setDraft({ ...draft, serverUrl: event.target.value }),
                })),
                field(t('account'), h('input', {
                  type: 'email', value: draft.account, spellCheck: false, placeholder: t('accountPlaceholder'),
                  onChange: event => setDraft({ ...draft, account: event.target.value }),
                })),
                field(t('password'), h('input', {
                  ref: passwordRef,
                  type: 'password', value: draft.password, autoComplete: 'new-password', placeholder: t('passwordPlaceholder'),
                  onChange: event => setDraft({ ...draft, password: event.target.value }),
                })),
                field(t('manifestPath'), h('input', {
                  type: 'text', value: draft.manifestPath, spellCheck: false,
                  onChange: event => setDraft({ ...draft, manifestPath: event.target.value }),
                })),
              ),
              h('div', { className: 'ps-row-actions' },
                h(SmallButton, { onClick: saveConnection, disabled: Boolean(busy), tone: 'primary' }, busy === 'save-connection' ? t('saving') : t('saveConnection')),
                h(SmallButton, { onClick: testConnection, disabled: Boolean(busy) }, busy === 'test-connection' ? t('testing') : t('testConnection')),
                credentialConfigured ? h(SmallButton, {
                  onClick: async () => {
                    if (!confirmClearPassword) {
                      setConfirmClearPassword(true)
                      return
                    }
                    setConfirmClearPassword(false)
                    await runDirect('clear-password', async () => {
                      const next = await call('clear-password')
                      applyData(next)
                      setDraft(prev => ({ ...prev, password: '' }))
                      return next
                    })
                  },
                  disabled: Boolean(busy),
                  tone: confirmClearPassword ? 'danger' : 'plain',
                }, confirmClearPassword ? t('confirmClearPassword') : t('clearPassword')) : null,
              ),
              testResult ? h('div', { className: 'ps-alert ps-alert--success' },
                h('div', { className: 'ps-alert-title' }, t('connectionOk', {
                  manifest: testResult.manifestExists
                    ? t('manifestPresent', { count: testResult.pluginCount || 0 })
                    : t('manifestAbsent'),
                })),
              ) : null,
              h('p', { className: 'ps-note' }, t('credentialNotice')),
              h('p', { className: 'ps-note' }, t('appPasswordHelp')),
              h('details', { className: 'ps-details' },
                h('summary', null, t('credentialStorageLabel')),
                h('dl', { className: 'ps-kv' },
                  h('dt', null, t('credentialPathLabel')), h('dd', null, h('code', null, data.storage?.credentialsFile || '—')),
                  h('dt', null, t('credentialKey')), h('dd', null, h('code', null, data.config?.credentialKey || '—')),
                  h('dt', null, t('stateFile')), h('dd', null, h('code', null, data.storage?.stateFile || '—')),
                  h('dt', null, t('profileLabel')), h('dd', null, h('code', null, data.profile?.name || '—')),
                ),
              ),
            ),

            h('div', { className: 'ps-card' },
              h('div', { className: 'ps-card-head' },
                h('h3', null, t('optionsTitle')),
                h(SmallButton, { onClick: () => setShowOptions(value => !value) }, showOptions ? t('hideDetails') : t('details')),
              ),
              h('div', { className: 'ps-options' },
                optionRow(t, 'autoPull', options.autoPull, t('autoPull'), t('autoPullHint'), value => setOptions({ ...options, autoPull: value })),
                optionRow(t, 'autoInstall', options.autoInstall, t('autoInstall'), t('autoInstallHint'), value => setOptions({ ...options, autoInstall: value })),
                optionRow(t, 'disableLocalOnly', options.disableLocalOnly, t('disableLocalOnly'), t('disableLocalOnlyHint'), value => setOptions({ ...options, disableLocalOnly: value })),
                optionRow(t, 'alignEnabled', options.alignEnabled, t('alignEnabled'), t('alignEnabledHint'), value => setOptions({ ...options, alignEnabled: value })),
              ),
              h('div', { className: 'ps-row-actions' },
                h(SmallButton, { onClick: saveOptions, disabled: Boolean(busy) }, t('saveOptions')),
              ),
              showOptions ? h('p', { className: 'ps-note' }, t('syncNowHint')) : null,
              autoSkipped === 'no-password' ? h('p', { className: 'ps-note ps-note--warn' }, t('autoPullSkippedNoPassword')) : null,
              autoSkipped === 'no-account' ? h('p', { className: 'ps-note ps-note--warn' }, t('autoPullSkippedNoAccount')) : null,
              data.official?.loaded === false ? h('p', { className: 'ps-note ps-note--warn' }, t('officialUnavailable')) : null,
            ),
          ),

          data.firstRun ? h('div', { className: 'ps-callout' },
            h('div', { className: 'ps-callout-title' }, t('firstRunTitle')),
            h('p', null, t('firstRunBody')),
            h('div', { className: 'ps-row-actions' },
              h(SmallButton, { onClick: () => setSelected(visibleCandidates.map(candidate => candidate.name)), tone: 'primary' }, t('firstRunSelectAll')),
              h(SmallButton, { onClick: () => localRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, t('firstRunBrowse')),
            ),
          ) : null,

          h('div', { className: 'ps-card' },
            h('div', { className: 'ps-card-head' },
              h('h3', null, t('cloudTitle')),
              h('span', { className: 'ps-muted' }, !cloud.fetchedAt ? t('cloudNotFetched') : cloud.exists ? t('cloudCount', { count: cloud.pluginCount || 0 }) : t('cloudEmpty')),
            ),
            h('div', { className: 'ps-meta' },
              cloud.fetchedAt ? t('cloudFetchedAt', { time: timeText(cloud.fetchedAt) }) : t('cloudNotFetched'),
              cloud.updatedAt ? ` · ${t('cloudUpdatedAt', { time: timeText(cloud.updatedAt) })}` : '',
              cloud.profileHint ? ` · ${t('cloudProfileHint')}: ${cloud.profileHint}` : '',
              ` · ${t('schemaVersion')}: ${cloud.schemaVersion || 1}`,
            ),
            cloud.warnings?.length ? h('details', { className: 'ps-details' },
              h('summary', null, `${t('warnings')} (${cloud.warnings.length})`),
              h('ul', null, cloud.warnings.map((warning, index) => h('li', { key: index }, warning))),
            ) : null,
            h('div', { className: 'ps-row-actions' },
              h(SmallButton, { onClick: () => startJob('refresh'), disabled: Boolean(busy) || jobRunning || !connectionReady }, t('refreshCloud')),
              h(SmallButton, { onClick: () => startJob('pull'), disabled: Boolean(busy) || jobRunning || !connectionReady, tone: 'primary' }, t('pullNow')),
            ),
            cloudRows.length === 0
              ? h('p', { className: 'ps-empty' }, cloud.fetchedAt ? t('cloudEmpty') : t('cloudNotFetched'))
              : h('div', { className: 'ps-table-wrap' },
                h('table', { className: 'ps-table' },
                  h('thead', null, h('tr', null,
                    h('th', null, t('name')),
                    h('th', null, t('version')),
                    h('th', null, t('status')),
                    h('th', null, t('enabled')),
                    h('th', null, t('portability')),
                    h('th', null, t('actions')),
                  )),
                  h('tbody', null, cloudRows.map(row => {
                    const canToggle = row.hasLocal && (row.status === 'synced' || row.status === 'version-mismatch')
                    const isRemoving = removeName === row.name
                    const needsStateUpload = row.hasLocal
                      && row.status === 'synced'
                      && row.portability === 'portable'
                      && row.localEnabled !== row.cloudEnabled
                    const localNewer = row.status === 'version-mismatch' && row.versionComparison === 1
                    const localOlder = row.status === 'version-mismatch' && row.versionComparison === -1
                    return h('tr', { key: row.name, className: row.status === 'pending-review' ? 'ps-row--muted' : undefined },
                      h('td', null,
                        h('div', { className: 'ps-package' }, row.name),
                        h('div', { className: 'ps-meta' }, sourceText(t, row.source)),
                      ),
                      h('td', null,
                        row.status === 'version-mismatch'
                          ? h('div', null,
                            h('div', null, t('versionLocal', { version: row.localVersion || '—' })),
                            h('div', { className: 'ps-meta' }, t('versionCloud', { version: row.cloudVersion || '—' })),
                          )
                          : row.version || '—',
                      ),
                      h('td', null,
                        h(Badge, { tone: statusTone(row.status) }, statusLabel(t, row.status)),
                        localNewer ? h('div', { className: 'ps-meta ps-hint' }, t('versionLocalNewer'))
                          : localOlder ? h('div', { className: 'ps-meta ps-hint' }, t('versionLocalOlder'))
                            : statusHint(t, row.status) ? h('div', { className: 'ps-meta ps-hint' }, statusHint(t, row.status)) : null,
                      ),
                      h('td', null,
                        canToggle
                          ? h('div', { className: 'ps-toggle-cell' },
                            h(Toggle, {
                              checked: row.localEnabled === true,
                              disabled: Boolean(busy) || jobRunning || row.status === 'pending-review',
                              label: `${row.name}: ${row.localEnabled ? t('enabled') : t('disabled')}`,
                              onChange: value => toggleEnabled(row.name, value),
                            }),
                            h('div', { className: 'ps-meta' }, t('cloudEnabledLabel', { state: row.cloudEnabled ? t('enabled') : t('disabled') })),
                          )
                          : h('span', { className: 'ps-meta' }, t('cloudEnabledLabel', { state: row.cloudEnabled ? t('enabled') : t('disabled') })),
                      ),
                      h('td', null, h(Badge, { tone: row.portability === 'portable' ? 'idle' : 'warn' },
                        row.portability === 'portable' ? t('portable') : t('machineBound'))),
                      h('td', null,
                        h('div', { className: 'ps-row-actions ps-row-actions--tight' },
                          localNewer
                            ? h(SmallButton, { onClick: () => startJob('sync-version', { name: row.name }), disabled: Boolean(busy) || jobRunning || !connectionReady, tone: 'primary' }, t('updateCloudVersion'))
                            : null,
                          localOlder
                            ? h(SmallButton, { onClick: () => startJob('upgrade', { name: row.name }), disabled: Boolean(busy) || jobRunning || !connectionReady, tone: 'primary' }, t('upgradeToLatest'))
                            : null,
                          needsStateUpload
                            ? h(SmallButton, { onClick: () => beginUpload([row.name]), disabled: Boolean(busy) || jobRunning || !connectionReady, tone: 'primary' }, t('uploadState'))
                            : null,
                          h(SmallButton, { onClick: () => removeFromCloud(row.name), disabled: Boolean(busy) || jobRunning || !connectionReady, tone: isRemoving ? 'danger' : 'plain' },
                            isRemoving ? t('confirmRemove') : t('remove')),
                        ),
                        isRemoving ? h('div', { className: 'ps-meta' }, t('removeHint')) : null,
                      ),
                    )
                  })),
                ),
              ),
          ),

          h('div', { className: 'ps-card', ref: localRef },
            h('div', { className: 'ps-card-head' },
              h('h3', null, t('localTitle')),
              h('span', { className: 'ps-muted' }, t('uploadableCount', { count: visibleCandidates.length })),
            ),
            h('div', { className: 'ps-row-actions' },
              h(SmallButton, {
                onClick: () => setSelected(visibleCandidates.map(candidate => candidate.name)),
                disabled: visibleCandidates.length === 0 || jobRunning,
              }, t('selectAll')),
              h(SmallButton, {
                onClick: () => setSelected([]),
                disabled: selected.length === 0 || jobRunning,
              }, t('clearSelection')),
              h(SmallButton, {
                onClick: () => beginUpload(selected),
                disabled: selectedCount === 0 || Boolean(busy) || jobRunning || !connectionReady,
                tone: 'primary',
              }, `${t('uploadSelected')} (${selectedCount})`),
            ),
            data.inventoryError ? h('p', { className: 'ps-note ps-note--warn' }, t('localInventoryError', { message: data.inventoryError })) : null,
            data.local?.warnings?.length ? h('details', { className: 'ps-details' },
              h('summary', null, `${t('localWarnings')} (${data.local.warnings.length})`),
              h('ul', null, data.local.warnings.map((warning, index) => h('li', { key: index }, warning))),
            ) : null,
            localRows.length === 0 && !data.inventoryError
              ? h('p', { className: 'ps-empty' }, t('localEmpty'))
              : h('div', { className: 'ps-table-wrap' },
                h('table', { className: 'ps-table' },
                  h('thead', null, h('tr', null,
                    h('th', { className: 'ps-check' }, h('span', { className: 'ps-visually-hidden' }, t('selectAll'))),
                    h('th', null, t('name')),
                    h('th', null, t('version')),
                    h('th', null, t('status')),
                    h('th', null, t('enabled')),
                    h('th', null, t('portability')),
                  )),
                  h('tbody', null, localRows.map(row => {
                    const uploadable = uploadableNames.has(row.name)
                    const checked = selected.includes(row.name)
                    return h('tr', { key: row.name, className: row.status === 'pending-review' ? 'ps-row--muted' : undefined },
                      h('td', { className: 'ps-check' },
                        uploadable
                          ? h('input', {
                            type: 'checkbox',
                            checked,
                            disabled: Boolean(busy) || jobRunning,
                            'aria-label': row.name,
                            onChange: () => setSelected(prev => prev.includes(row.name) ? prev.filter(name => name !== row.name) : [...prev, row.name]),
                          })
                          : null,
                      ),
                      h('td', null,
                        h('div', { className: 'ps-package' }, row.name),
                        h('div', { className: 'ps-meta' }, sourceText(t, row.source)),
                      ),
                      h('td', null, row.version || '—'),
                      h('td', null,
                        h(Badge, { tone: statusTone(row.status) }, statusLabel(t, row.status)),
                        statusHint(t, row.status) ? h('div', { className: 'ps-meta ps-hint' }, statusHint(t, row.status)) : null,
                      ),
                      h('td', null,
                        row.hasLocal
                          ? h(Toggle, {
                            checked: row.localEnabled === true,
                            disabled: Boolean(busy) || jobRunning || row.status === 'pending-review',
                            label: `${row.name}: ${row.localEnabled ? t('enabled') : t('disabled')}`,
                            onChange: value => toggleEnabled(row.name, value),
                          })
                          : h('span', { className: 'ps-meta' }, '—'),
                      ),
                      h('td', null, h(Badge, { tone: row.portability === 'portable' ? 'idle' : 'warn' },
                        row.portability === 'portable' ? t('portable') : t('machineBound'))),
                    )
                  })),
                ),
              ),
            h('p', { className: 'ps-note' }, t('toggleNeedsUpload')),
          ),

          h('div', { className: 'ps-card ps-job' },
            h('div', { className: 'ps-card-head' },
              h('h3', null, t('lastSync')),
              h('span', { className: 'ps-muted' }, data.lastSync?.at ? timeText(data.lastSync.at) : t('neverSynced')),
            ),
            !job && data.lastSync?.status === 'failed' ? h('div', { className: 'ps-job-head' },
              h(Badge, { tone: 'error' }, t('jobFailed')),
            ) : null,
            !job && data.lastSync?.status === 'partial' ? h('div', { className: 'ps-job-head' },
              h(Badge, { tone: 'warn' }, t('jobPartial')),
            ) : null,
            jobRunning ? h('div', { className: 'ps-progress', role: 'progressbar', 'aria-label': t('jobRunning'), 'aria-valuetext': t('jobRunning') },
              h('div', { className: 'ps-progress-track' }, h('div', { className: 'ps-progress-bar' })),
              h('div', { className: 'ps-meta' }, `${t('jobRunning')} · ${job.kind}`),
            ) : null,
            job ? h('div', { className: 'ps-job-head', 'aria-live': 'polite' },
              h(Badge, { tone: job.status === 'failed' ? 'error' : job.status === 'partial' ? 'warn' : job.status === 'running' ? 'info' : 'success' },
                job.status === 'running' ? t('jobRunning') : job.status === 'failed' ? t('jobFailed') : job.status === 'partial' ? t('jobPartial') : t('jobFinished')),
              h('span', { className: 'ps-meta' }, job.startedAt ? timeText(job.startedAt) : ''),
            ) : null,
            lastSummary ? h(SummaryChips, { t, summary: lastSummary }) : null,
            job?.result?.kind === 'push' ? h('p', { className: 'ps-note' }, t('uploadSucceeded', { count: job.result.summary?.count || 0 })) : null,
            job?.result?.kind === 'remove' ? h('p', { className: 'ps-note' }, t('removedFromCloud', { count: job.result.summary?.count || 0 })) : null,
            job?.result?.kind === 'sync-version' ? h('p', { className: 'ps-note' }, t('syncVersionDone', { from: job.result.summary?.from || '—', to: job.result.summary?.to || '—' })) : null,
            job?.result?.kind === 'upgrade' ? h('p', { className: 'ps-note' }, t('upgradeDone', { name: job.result.summary?.name || '', from: job.result.summary?.from || '—', to: job.result.summary?.to || '—' })) : null,
            !job && data.lastSync?.kind === 'sync-version' ? h('p', { className: 'ps-note' }, t('syncVersionDone', { from: data.lastSync.summary?.from || '—', to: data.lastSync.summary?.to || '—' })) : null,
            !job && data.lastSync?.kind === 'upgrade' ? h('p', { className: 'ps-note' }, t('upgradeDone', { name: data.lastSync.summary?.name || '', from: data.lastSync.summary?.from || '—', to: data.lastSync.summary?.to || '—' })) : null,
            job?.result?.summary?.cloudError ? h('p', { className: 'ps-note ps-note--warn' }, t('cloudVersionUpdateFailed', { message: job.result.summary.cloudError })) : null,
            !job && data.lastSync?.summary?.cloudError ? h('p', { className: 'ps-note ps-note--warn' }, t('cloudVersionUpdateFailed', { message: data.lastSync.summary.cloudError })) : null,
            lastSummary?.restartRequired || lastSummary?.installed?.length ? h('p', { className: 'ps-note ps-note--warn' }, t('restartHint')) : null,
            lastSummary?.firstRun ? h('p', { className: 'ps-note ps-note--warn' }, t('firstRunNeeded')) : null,
            failedList.length > 0 ? h('ul', { className: 'ps-error-list', 'aria-live': 'polite' }, failedList.map((failure, index) =>
              h('li', { key: `${failure.name}-${index}` },
                h('strong', null, failure.name), `: `, failure.message,
                failure.code ? h('span', { className: 'ps-meta' }, ` (${failure.code})`) : null,
              ))) : null,
            job?.steps?.length ? h('details', { className: 'ps-details', open: jobRunning ? true : undefined },
              h('summary', null, `${t('stepStatus')} (${job.steps.length})`),
              h('ul', { className: 'ps-steps' }, job.steps.map((step, index) => h('li', { key: `${step.id}-${index}`, className: `ps-step ps-step--${step.status}` },
                h('span', { className: 'ps-step-dot', 'aria-hidden': 'true' }),
                h('span', { className: 'ps-step-label' }, stepLabel(t, step.id)),
                step.detail ? h('span', { className: 'ps-meta' }, step.detail) : null,
              ))),
            ) : h('p', { className: 'ps-note' }, t('noSteps')),
            h('div', { className: 'ps-row-actions' },
              h(SmallButton, { onClick: retryLast, disabled: Boolean(busy) || jobRunning, tone: 'primary' }, t('retry')),
              h(SmallButton, { onClick: focusPassword }, t('updatePassword')),
            ),
            h('p', { className: 'ps-note' }, t('appPasswordOnly')),
          ),
        )
      }

      return PluginSyncSection
    }

    function field(label, input) {
      return h('label', { className: 'ps-field' },
        h('span', { className: 'ps-label' }, label),
        input,
      )
    }

    function optionRow(t, key, checked, label, hint, onChange) {
      return h('div', { className: 'ps-option', key },
        h(Toggle, { checked, label, onChange }),
        h('div', null,
          h('div', { className: 'ps-option-label' }, label),
          h('div', { className: 'ps-meta' }, hint),
        ),
      )
    }

    function sourceText(t, source) {
      if (!source) return t('unknown')
      const type = source.type || 'npm'
      return `${type} · ${source.spec || ''}`
    }

    const CSS = `
      .ps-section { display: flex; flex-direction: column; gap: 16px; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.45; }
      .ps-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
      .ps-title { margin: 0; font-size: 18px; line-height: 1.3; font-weight: 650; letter-spacing: -0.01em; }
      .ps-subtitle { margin: 6px 0 0; color: var(--dsw-alias-label-secondary); max-width: 70ch; }
      .ps-header-status { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
      .ps-grid { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr); gap: 16px; align-items: start; }
      @media (max-width: 760px) { .ps-grid { grid-template-columns: minmax(0, 1fr); } }
      .ps-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 14px; background: var(--dsw-alias-bg-layer-1); min-width: 0; }
      .ps-card-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; }
      .ps-card-head h3 { margin: 0; font-size: 14px; font-weight: 650; }
      .ps-card-hint { margin: 0 0 10px; color: var(--dsw-alias-label-secondary); }
      .ps-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
      @media (max-width: 560px) { .ps-form { grid-template-columns: minmax(0, 1fr); } }
      .ps-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .ps-label { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .ps-field input { width: 100%; box-sizing: border-box; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); padding: 7px 8px; font: inherit; }
      .ps-field input:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; border-color: transparent; }
      .ps-field input::placeholder { color: var(--dsw-alias-label-secondary); opacity: 0.8; }
      .ps-row-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
      .ps-row-actions--tight { margin-top: 0; gap: 4px; }
      .ps-button { border: 1px solid var(--dsw-alias-border-l2); border-radius: 7px; background: transparent; color: var(--dsw-alias-label-primary); padding: 5px 9px; font: inherit; font-size: 12px; cursor: pointer; min-height: 28px; }
      .ps-button:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
      .ps-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
      .ps-button:disabled { opacity: 0.5; cursor: not-allowed; }
      .ps-button--primary { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
      .ps-button--warn { border-color: var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-state-warn-primary); }
      .ps-button--danger { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
      .ps-note { margin: 10px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .ps-note--warn { color: var(--dsw-alias-state-warn-primary); }
      .ps-muted { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .ps-meta { color: var(--dsw-alias-label-secondary); font-size: 11px; }
      .ps-hint { max-width: 42ch; margin-top: 3px; }
      .ps-badge { display: inline-flex; align-items: center; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; padding: 1px 7px; font-size: 11px; line-height: 1.45; white-space: nowrap; }
      .ps-badge--success { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
      .ps-badge--warn { color: var(--dsw-alias-state-warn-primary); border-color: var(--dsw-alias-state-warn-primary); }
      .ps-badge--error { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
      .ps-badge--info { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
      .ps-badge--muted { color: var(--dsw-alias-state-idle-primary); border-color: var(--dsw-alias-border-l1); }
      .ps-badge--idle { color: var(--dsw-alias-label-secondary); border-color: var(--dsw-alias-border-l1); }
      .ps-alert { border: 1px solid var(--dsw-alias-border-l1); border-left-width: 3px; border-radius: 8px; padding: 10px 12px; background: var(--dsw-alias-bg-layer-1); margin: 4px 0; }
      .ps-alert--error { border-left-color: var(--dsw-alias-state-error-primary); }
      .ps-alert--success { border-left-color: var(--dsw-alias-state-success-primary); }
      .ps-alert-title { font-weight: 600; margin-bottom: 4px; }
      .ps-alert-body { color: var(--dsw-alias-label-secondary); }
      .ps-details { margin-top: 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .ps-details summary { cursor: pointer; color: var(--dsw-alias-label-secondary); }
      .ps-details pre { margin: 6px 0 0; padding: 8px; overflow: auto; background: var(--dsw-alias-bg-base); border-radius: 6px; max-height: 180px; white-space: pre-wrap; }
      .ps-kv { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 10px; margin: 8px 0 0; }
      .ps-kv dt { color: var(--dsw-alias-label-secondary); }
      .ps-kv dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
      .ps-kv code { font-size: 11px; }
      .ps-callout { border: 1px solid var(--dsw-alias-brand-primary); border-radius: 10px; padding: 14px; background: var(--dsw-alias-bg-layer-1); }
      .ps-callout-title { font-weight: 650; margin-bottom: 4px; color: var(--dsw-alias-brand-primary); }
      .ps-callout p { margin: 0; color: var(--dsw-alias-label-secondary); max-width: 78ch; }
      .ps-options { display: flex; flex-direction: column; gap: 10px; }
      .ps-option { display: flex; align-items: flex-start; gap: 10px; }
      .ps-option-label { font-weight: 550; }
      .ps-switch { width: 30px; height: 18px; padding: 0; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); position: relative; cursor: pointer; flex: 0 0 auto; margin-top: 1px; }
      .ps-switch--on { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
      .ps-switch:disabled { opacity: 0.5; cursor: not-allowed; }
      .ps-switch:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
      .ps-switch-thumb { position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: var(--dsw-alias-bg-base); transition: transform 120ms ease; }
      .ps-switch--on .ps-switch-thumb { transform: translateX(12px); }
      .ps-toggle-cell { display: flex; flex-direction: column; gap: 3px; align-items: flex-start; }
      .ps-table-wrap { overflow-x: auto; margin-top: 10px; }
      .ps-table { width: 100%; border-collapse: collapse; min-width: 620px; }
      .ps-table th { text-align: left; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); padding: 5px 7px; border-bottom: 1px solid var(--dsw-alias-border-l1); white-space: nowrap; }
      .ps-table td { padding: 7px; border-bottom: 1px solid var(--dsw-alias-border-l1); vertical-align: top; }
      .ps-table tr:last-child td { border-bottom: 0; }
      .ps-row--muted td { color: var(--dsw-alias-label-secondary); }
      .ps-row--muted .ps-package { color: var(--dsw-alias-label-secondary); }
      .ps-package { font-weight: 550; overflow-wrap: anywhere; }
      .ps-check { width: 22px; }
      .ps-check input { accent-color: var(--dsw-alias-brand-primary); }
      .ps-visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
      .ps-empty { margin: 10px 0 0; color: var(--dsw-alias-label-secondary); }
      .ps-confirm { border: 1px solid var(--dsw-alias-brand-primary); border-radius: 10px; padding: 12px 14px; background: var(--dsw-alias-bg-layer-1); }
      .ps-confirm-title { font-weight: 650; color: var(--dsw-alias-brand-primary); margin-bottom: 4px; }
      .ps-progress { margin: 8px 0 10px; }
      .ps-progress-track { height: 4px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }
      .ps-progress-bar { width: 35%; height: 100%; background: var(--dsw-alias-brand-primary); border-radius: 999px; animation: ps-indeterminate 1.2s ease-in-out infinite; }
      @keyframes ps-indeterminate { 0% { transform: translateX(-100%); } 100% { transform: translateX(320%); } }
      .ps-job-head { display: flex; align-items: center; gap: 8px; margin-top: 6px; }
      .ps-chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; }
      .ps-error-list { margin: 8px 0 0; padding-left: 18px; color: var(--dsw-alias-state-error-primary); }
      .ps-error-list li { margin: 3px 0; }
      .ps-steps { list-style: none; margin: 6px 0 0; padding: 0; max-height: 220px; overflow: auto; }
      .ps-step { display: flex; align-items: baseline; gap: 6px; padding: 3px 0; }
      .ps-step-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); flex: 0 0 auto; }
      .ps-step--running .ps-step-dot { background: var(--dsw-alias-brand-primary); }
      .ps-step--done .ps-step-dot { background: var(--dsw-alias-state-success-primary); }
      .ps-step--failed .ps-step-dot { background: var(--dsw-alias-state-error-primary); }
      .ps-step-label { font-size: 12px; }
      @media (prefers-reduced-motion: reduce) { .ps-progress-bar { animation: none; width: 100%; } .ps-switch-thumb { transition: none; } }
    `

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en: EN, zh: ZH }), 'plugin-sync: settings dictionaries')
        const Section = makeSection(ctx)
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'plugin-sync',
          order: 17,
          label: () => ctx.locale.bind(NS)('nav'),
          locale: NS,
        }, Section))
      },
    }
  },
})
