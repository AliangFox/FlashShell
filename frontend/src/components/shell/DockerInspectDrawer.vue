<template>
  <el-drawer
    :model-value="modelValue"
    size="640px"
    destroy-on-close
    class="docker-inspect-drawer"
    :title="drawerTitle"
    @update:model-value="(v) => $emit('update:modelValue', v)"
  >
    <div v-if="loading" class="dinspect-state">正在读取容器详情…</div>
    <div v-else-if="errorText" class="dinspect-state is-error">
      <p>{{ errorText }}</p>
      <el-button size="small" @click="load">重试</el-button>
    </div>
    <div v-else-if="detail" class="dinspect-wrap">
      <!-- 顶部状态摘要条 -->
      <div class="dinspect-hero">
        <span class="dinspect-pill" :class="`is-${detail.state}`">{{ stateLabel(detail.state) }}</span>
        <span v-if="healthLabel(detail.health)" class="dinspect-pill" :class="`is-health-${detail.health}`">
          健康: {{ healthLabel(detail.health) }}
        </span>
        <span v-if="detail.oomKilled" class="dinspect-pill is-danger">OOMKilled</span>
        <span v-if="detail.restartCount > 0" class="dinspect-pill is-warn">重启 {{ detail.restartCount }} 次</span>
        <div class="dinspect-spacer" />
        <el-button size="small" @click="load">刷新</el-button>
      </div>

      <!-- 内部子页签 -->
      <div class="dinspect-tabs" role="tablist">
        <button
          v-for="t in tabs"
          :key="t.key"
          type="button"
          class="dinspect-tab"
          :class="{ active: activeTab === t.key }"
          @click="activeTab = t.key"
        >
          {{ t.label }}
        </button>
      </div>

      <!-- 概览 -->
      <div v-if="activeTab === 'overview'" class="dinspect-body">
        <div class="dinspect-kv-grid">
          <div class="dinspect-kv">
            <span class="kv-k">容器 ID</span>
            <span class="kv-v mono">
              {{ shortImageId(detail.id, 24) }}
              <button type="button" class="mini-copy" @click="copyText(detail.id, '容器 ID')">复制</button>
            </span>
          </div>
          <div class="dinspect-kv">
            <span class="kv-k">镜像</span>
            <span class="kv-v mono" :title="detail.image">{{ detail.image || '—' }}</span>
          </div>
          <div class="dinspect-kv">
            <span class="kv-k">重启策略</span>
            <span class="kv-v mono">{{ detail.restartPolicy || 'no' }}</span>
          </div>
          <div class="dinspect-kv">
            <span class="kv-k">工作目录</span>
            <span class="kv-v mono">{{ detail.workingDir || '—' }}</span>
          </div>
          <div class="dinspect-kv">
            <span class="kv-k">创建时间</span>
            <span class="kv-v mono">{{ formatIso(detail.created) }}</span>
          </div>
          <div class="dinspect-kv">
            <span class="kv-k">启动时间</span>
            <span class="kv-v mono">{{ formatIso(detail.startedAt) }}</span>
          </div>
          <div v-if="detail.state !== 'running'" class="dinspect-kv">
            <span class="kv-k">退出码</span>
            <span class="kv-v mono">{{ detail.exitCode }}</span>
          </div>
          <div v-if="detail.user" class="dinspect-kv">
            <span class="kv-k">运行用户</span>
            <span class="kv-v mono">{{ detail.user }}</span>
          </div>
        </div>

        <div v-if="commandLine" class="dinspect-block">
          <div class="block-head">
            <span>启动命令</span>
            <button type="button" class="mini-copy" @click="copyText(commandLine, '启动命令')">复制</button>
          </div>
          <pre class="dinspect-code">{{ commandLine }}</pre>
        </div>

        <div v-if="detail.healthLogs && detail.healthLogs.length" class="dinspect-block">
          <div class="block-head">
            <span>健康检查最近探测 ({{ detail.healthLogs.length }})</span>
          </div>
          <div class="health-log-list">
            <div v-for="(hl, idx) in recentHealthLogs" :key="idx" class="health-log-item">
              <div class="health-log-meta">
                <span class="hl-code" :class="hl.exitCode === 0 ? 'is-ok' : 'is-err'">exit {{ hl.exitCode }}</span>
                <span class="hl-time">{{ formatIso(hl.end || hl.start) }}</span>
              </div>
              <pre v-if="hl.output" class="hl-output">{{ hl.output }}</pre>
            </div>
          </div>
        </div>
      </div>

      <!-- 环境变量 -->
      <div v-else-if="activeTab === 'env'" class="dinspect-body">
        <div class="env-toolbar">
          <el-input v-model="envQuery" size="small" placeholder="搜索环境变量 KEY / VALUE..." clearable />
          <el-button size="small" @click="revealAllSecrets = !revealAllSecrets">
            {{ revealAllSecrets ? '隐藏敏感值' : '显示敏感值' }}
          </el-button>
        </div>
        <div v-if="filteredEnvs.length" class="env-list">
          <div v-for="(item, idx) in filteredEnvs" :key="idx" class="env-row">
            <span class="env-k mono" :title="item.key">{{ item.key }}</span>
            <span class="env-v mono" :title="isRevealed(item) ? item.value : '敏感值已隐藏'">
              {{ isRevealed(item) ? (item.value || '""') : '••••••••' }}
            </span>
            <div class="env-acts">
              <button
                v-if="item.sensitive"
                type="button"
                class="mini-copy"
                @click="toggleSecret(item.key)"
              >{{ isRevealed(item) ? '隐藏' : '查看' }}</button>
              <button type="button" class="mini-copy" @click="copyText(item.value, item.key)">复制值</button>
            </div>
          </div>
        </div>
        <div v-else class="dinspect-empty">无匹配的环境变量</div>
      </div>

      <!-- 挂载卷 -->
      <div v-else-if="activeTab === 'mounts'" class="dinspect-body">
        <div v-if="detail.mounts && detail.mounts.length" class="mount-list">
          <div v-for="(m, idx) in detail.mounts" :key="idx" class="mount-card">
            <div class="mount-head">
              <span class="mount-type">{{ m.type || 'bind' }}</span>
              <span class="mount-rw" :class="m.rw ? 'is-rw' : 'is-ro'">{{ m.rw ? 'RW' : 'RO' }}</span>
              <div class="dinspect-spacer" />
              <button
                v-if="canOpenSftp(m.source)"
                type="button"
                class="mini-copy is-accent"
                @click="openInSftp(m.source)"
              >在 SFTP 打开</button>
              <button type="button" class="mini-copy" @click="copyText(m.source, '宿主机路径')">复制路径</button>
            </div>
            <div class="mount-line">
              <span class="mount-label">宿主机</span>
              <span class="mount-path mono" :title="m.source">{{ m.source || '—' }}</span>
            </div>
            <div class="mount-line">
              <span class="mount-label">容器内</span>
              <span class="mount-path mono" :title="m.destination">{{ m.destination || '—' }}</span>
            </div>
          </div>
        </div>
        <div v-else class="dinspect-empty">该容器未配置挂载卷</div>
      </div>

      <!-- 网络与端口 -->
      <div v-else-if="activeTab === 'network'" class="dinspect-body">
        <div class="dinspect-block">
          <div class="block-head"><span>已加入网络</span></div>
          <div v-if="detail.networks && detail.networks.length" class="net-list">
            <div v-for="n in detail.networks" :key="n.name" class="net-card">
              <div class="net-title">{{ n.name }}</div>
              <div class="net-meta">
                <span>IP: <code class="mono">{{ n.ipAddress || '—' }}</code></span>
                <button v-if="n.ipAddress" type="button" class="mini-copy" @click="copyText(n.ipAddress, '容器 IP')">复制</button>
                <span>网关: <code class="mono">{{ n.gateway || '—' }}</code></span>
                <span v-if="n.macAddress">MAC: <code class="mono">{{ n.macAddress }}</code></span>
              </div>
            </div>
          </div>
          <div v-else class="dinspect-empty">无网络信息</div>
        </div>

        <div class="dinspect-block">
          <div class="block-head"><span>端口映射</span></div>
          <div v-if="detail.ports && detail.ports.length" class="port-list">
            <div v-for="(p, idx) in detail.ports" :key="idx" class="port-item mono">
              <span>{{ p.hostIp || '0.0.0.0' }}:{{ p.hostPort }} → {{ p.containerPort }}/{{ p.protocol || 'tcp' }}</span>
              <button
                type="button"
                class="mini-copy"
                @click="copyText(`${p.hostIp && p.hostIp !== '0.0.0.0' && p.hostIp !== '::' ? p.hostIp : '127.0.0.1'}:${p.hostPort}`, '端口')"
              >复制</button>
            </div>
          </div>
          <div v-else class="dinspect-empty">未发布宿主机端口</div>
        </div>
      </div>

      <!-- 原始 JSON -->
      <div v-else class="dinspect-body">
        <div class="env-toolbar">
          <span class="raw-hint">完整 docker inspect JSON</span>
          <div class="dinspect-spacer" />
          <el-button size="small" @click="copyText(detail.rawJson, 'JSON')">复制 JSON</el-button>
        </div>
        <pre class="dinspect-raw">{{ detail.rawJson }}</pre>
      </div>
    </div>
  </el-drawer>
</template>

<script>
import { ref, computed, watch } from 'vue'
import { ElMessage } from 'element-plus'
import * as App from '../../../wailsjs/go/app/App'
import { stateLabel, healthLabel, shortImageId, parseEnvEntry } from '../../utils/dockerFormat'

export default {
  name: 'DockerInspectDrawer',
  props: {
    modelValue: { type: Boolean, default: false },
    machineName: { type: String, default: '' },
    container: { type: Object, default: null },
  },
  emits: ['update:modelValue', 'open-sftp'],
  setup(props, { emit }) {
    const loading = ref(false)
    const errorText = ref('')
    const detail = ref(null)
    const activeTab = ref('overview')
    const envQuery = ref('')
    const revealAllSecrets = ref(false)
    const revealedKeys = ref({})

    const drawerTitle = computed(() =>
      props.container?.name ? `容器详情 · ${props.container.name}` : '容器详情',
    )

    const tabs = computed(() => {
      const d = detail.value
      return [
        { key: 'overview', label: '概览' },
        { key: 'env', label: `环境变量 (${d?.env?.length || 0})` },
        { key: 'mounts', label: `挂载卷 (${d?.mounts?.length || 0})` },
        { key: 'network', label: `网络/端口 (${d?.networks?.length || 0})` },
        { key: 'raw', label: '原始 JSON' },
      ]
    })

    const commandLine = computed(() => {
      const d = detail.value
      if (!d) return ''
      const parts = [...(d.entrypoint || []), ...(d.cmd || [])].filter(Boolean)
      return parts.join(' ')
    })

    const recentHealthLogs = computed(() => {
      const list = detail.value?.healthLogs || []
      return [...list].reverse().slice(0, 5)
    })

    const parsedEnvs = computed(() => (detail.value?.env || []).map(parseEnvEntry))

    const filteredEnvs = computed(() => {
      const q = envQuery.value.trim().toLowerCase()
      if (!q) return parsedEnvs.value
      return parsedEnvs.value.filter(
        (e) => e.key.toLowerCase().includes(q) || (!e.sensitive && e.value.toLowerCase().includes(q)),
      )
    })

    const isRevealed = (item) =>
      !item.sensitive || revealAllSecrets.value || !!revealedKeys.value[item.key]

    const toggleSecret = (key) => {
      revealedKeys.value = {
        ...revealedKeys.value,
        [key]: !revealedKeys.value[key],
      }
    }

    const formatIso = (s) => {
      if (!s || String(s).startsWith('0001-01-01')) return '—'
      const d = new Date(s)
      if (Number.isNaN(d.getTime())) return s
      return d.toLocaleString()
    }

    const canOpenSftp = (src) => typeof src === 'string' && src.startsWith('/')

    const openInSftp = (sourcePath) => {
      emit('open-sftp', sourcePath)
      emit('update:modelValue', false)
    }

    const copyText = async (text, label = '内容') => {
      try {
        await navigator.clipboard.writeText(String(text || ''))
        ElMessage.success(`已复制${label}`)
      } catch {
        ElMessage.error('复制失败')
      }
    }

    const callInspect = (machineName, containerID) => {
      const fn =
        App?.GetShellDockerContainerDetail ||
        (typeof window !== 'undefined' && window?.go?.app?.App?.GetShellDockerContainerDetail)
      if (typeof fn !== 'function') {
        throw new Error('后端未提供 GetShellDockerContainerDetail，请重新构建应用')
      }
      return fn(machineName, containerID)
    }

    const load = async () => {
      if (!props.machineName || !props.container?.id) return
      loading.value = true
      errorText.value = ''
      try {
        const res = await callInspect(props.machineName, props.container.id)
        if (res?.error) {
          errorText.value = res.error
          detail.value = null
        } else {
          detail.value = res
        }
      } catch (e) {
        errorText.value = String(e || '获取容器详情失败')
        detail.value = null
      } finally {
        loading.value = false
      }
    }

    watch(
      () => [props.modelValue, props.container?.id],
      ([visible]) => {
        if (visible) {
          activeTab.value = 'overview'
          envQuery.value = ''
          revealAllSecrets.value = false
          revealedKeys.value = {}
          void load()
        }
      },
      { immediate: true },
    )

    return {
      loading,
      errorText,
      detail,
      activeTab,
      tabs,
      drawerTitle,
      commandLine,
      recentHealthLogs,
      envQuery,
      revealAllSecrets,
      filteredEnvs,
      isRevealed,
      toggleSecret,
      formatIso,
      canOpenSftp,
      openInSftp,
      copyText,
      load,
      stateLabel,
      healthLabel,
      shortImageId,
    }
  },
}
</script>

<style scoped>
.dinspect-state {
  padding: 40px 16px;
  text-align: center;
  color: var(--muted, #9ca3af);
  font-size: 13px;
}
.dinspect-state.is-error {
  color: var(--danger, #f87171);
}
.dinspect-wrap {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: 10px;
}
.dinspect-hero {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.dinspect-spacer { flex: 1; }
.dinspect-pill {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 9999px;
  font-size: 11.5px;
  font-weight: 500;
  background: var(--surface-2, rgba(255,255,255,0.08));
  color: var(--fg-2, #d1d5db);
}
.dinspect-pill.is-running,
.dinspect-pill.is-health-healthy {
  background: color-mix(in srgb, #34d399 16%, transparent);
  color: #34d399;
}
.dinspect-pill.is-danger,
.dinspect-pill.is-health-unhealthy {
  background: color-mix(in srgb, #f87171 16%, transparent);
  color: #f87171;
}
.dinspect-pill.is-warn,
.dinspect-pill.is-health-starting,
.dinspect-pill.is-restarting {
  background: color-mix(in srgb, #fbbf24 16%, transparent);
  color: #fbbf24;
}
.dinspect-tabs {
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--border, rgba(255,255,255,0.08));
  padding-bottom: 6px;
  flex-wrap: wrap;
}
.dinspect-tab {
  border: none;
  background: transparent;
  color: var(--muted, #9ca3af);
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 12px;
  cursor: pointer;
}
.dinspect-tab:hover {
  background: var(--surface-2, rgba(255,255,255,0.06));
  color: var(--fg, #e5e7eb);
}
.dinspect-tab.active {
  background: color-mix(in srgb, var(--accent, #3b82f6) 15%, transparent);
  color: var(--accent, #60a5fa);
  font-weight: 600;
}
.dinspect-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-right: 4px;
}
.dinspect-kv-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 12px;
}
.dinspect-kv {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--surface-2, rgba(255,255,255,0.03));
  border: 1px solid var(--border, rgba(255,255,255,0.06));
}
.kv-k {
  font-size: 11px;
  color: var(--muted, #9ca3af);
}
.kv-v {
  font-size: 12px;
  color: var(--fg, #e5e7eb);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: flex;
  align-items: center;
  gap: 6px;
}
.mono {
  font-family: var(--font-mono, ui-monospace, Menlo, monospace);
}
.mini-copy {
  border: 1px solid var(--border, rgba(255,255,255,0.12));
  background: transparent;
  color: var(--muted, #9ca3af);
  border-radius: 4px;
  padding: 1px 6px;
  font-size: 11px;
  cursor: pointer;
  flex-shrink: 0;
}
.mini-copy:hover {
  color: var(--fg, #e5e7eb);
  border-color: var(--border-strong, rgba(255,255,255,0.24));
}
.mini-copy.is-accent {
  color: var(--accent, #60a5fa);
  border-color: color-mix(in srgb, var(--accent, #60a5fa) 35%, transparent);
}
.dinspect-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 600;
  color: var(--fg-2, #d1d5db);
}
.dinspect-code,
.dinspect-raw {
  margin: 0;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--term-bg, #0d1117);
  border: 1px solid var(--border, rgba(255,255,255,0.08));
  color: var(--term-fg, #d1d5db);
  font-family: var(--font-mono, ui-monospace, Menlo, monospace);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-all;
}
.dinspect-raw {
  flex: 1;
  overflow: auto;
  white-space: pre;
  word-break: normal;
}
.health-log-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.health-log-item {
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--surface-2, rgba(255,255,255,0.03));
  border: 1px solid var(--border, rgba(255,255,255,0.06));
}
.health-log-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
}
.hl-code.is-ok { color: #34d399; }
.hl-code.is-err { color: #f87171; }
.hl-time { color: var(--muted, #9ca3af); font-family: var(--font-mono, monospace); }
.hl-output {
  margin: 4px 0 0;
  font-size: 11.5px;
  font-family: var(--font-mono, monospace);
  color: var(--fg-2, #d1d5db);
  white-space: pre-wrap;
  word-break: break-all;
}
.env-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
}
.env-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.env-row {
  display: grid;
  grid-template-columns: minmax(120px, 1.1fr) minmax(120px, 1.6fr) auto;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--surface-2, rgba(255,255,255,0.03));
  font-size: 12px;
}
.env-k {
  color: var(--fg, #e5e7eb);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.env-v {
  color: var(--muted, #9ca3af);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.env-acts {
  display: flex;
  gap: 4px;
}
.mount-list,
.net-list,
.port-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.mount-card,
.net-card {
  padding: 9px 10px;
  border-radius: 6px;
  background: var(--surface-2, rgba(255,255,255,0.03));
  border: 1px solid var(--border, rgba(255,255,255,0.06));
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.mount-head {
  display: flex;
  align-items: center;
  gap: 6px;
}
.mount-type {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  color: var(--fg-2, #d1d5db);
}
.mount-rw {
  font-size: 10.5px;
  padding: 0 5px;
  border-radius: 4px;
}
.mount-rw.is-rw {
  background: color-mix(in srgb, #34d399 15%, transparent);
  color: #34d399;
}
.mount-rw.is-ro {
  background: color-mix(in srgb, #fbbf24 15%, transparent);
  color: #fbbf24;
}
.mount-line {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 12px;
}
.mount-label {
  width: 42px;
  flex-shrink: 0;
  font-size: 11px;
  color: var(--muted, #9ca3af);
}
.mount-path {
  color: var(--fg, #e5e7eb);
  word-break: break-all;
}
.net-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--fg, #e5e7eb);
}
.net-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 12px;
  color: var(--muted, #9ca3af);
}
.port-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--surface-2, rgba(255,255,255,0.03));
  font-size: 12px;
  color: var(--fg, #e5e7eb);
}
.raw-hint {
  font-size: 12px;
  color: var(--muted, #9ca3af);
}
.dinspect-empty {
  padding: 24px 12px;
  text-align: center;
  color: var(--muted, #9ca3af);
  font-size: 12.5px;
}
</style>
