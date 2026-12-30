<template>
  <el-dialog
    :model-value="modelValue"
    class="docker-log-dialog"
    :title="title"
    width="880px"
    destroy-on-close
    @update:model-value="(v) => onVisible(v)"
    @closed="onClosed"
  >
    <div class="dlog-toolbar">
      <el-select v-model="tailCount" size="small" class="dlog-select" @change="reloadSnapshot">
        <el-option v-for="n in tailOptions" :key="n" :label="`最近 ${n} 行`" :value="n" />
      </el-select>
      <el-select v-model="sinceVal" size="small" class="dlog-select" @change="reloadSnapshot">
        <el-option v-for="o in sinceOptions" :key="o.value" :label="o.label" :value="o.value" />
      </el-select>
      <el-checkbox v-model="showTimestamps" size="small" @change="reloadSnapshot">时间戳</el-checkbox>
      <el-checkbox v-model="wordWrap" size="small">自动换行</el-checkbox>
      <el-switch v-model="follow" size="small" active-text="跟随" @change="onFollowChange" />
      <div class="dlog-spacer" />
      <el-button size="small" @click="reloadSnapshot">刷新</el-button>
    </div>

    <div class="dlog-toolbar dlog-filter-bar">
      <el-input
        v-model="searchQuery"
        size="small"
        class="dlog-search"
        placeholder="在已加载日志中过滤关键词..."
        clearable
      />
      <el-radio-group v-model="levelFilter" size="small">
        <el-radio-button label="all">全部</el-radio-button>
        <el-radio-button label="warn">WARN+</el-radio-button>
        <el-radio-button label="error">ERROR</el-radio-button>
      </el-radio-group>
      <span class="dlog-count">{{ filteredLines.length }}/{{ lines.length }} 行</span>
      <div class="dlog-spacer" />
      <el-button size="small" :disabled="!filteredLines.length" @click="exportLog">导出</el-button>
      <el-button size="small" :disabled="!filteredLines.length" @click="copy">复制</el-button>
      <el-button size="small" @click="clear">清空</el-button>
    </div>

    <pre
      ref="logRef"
      class="dlog-body"
      :class="{ 'is-nowrap': !wordWrap }"
      aria-label="容器日志"
    >{{ text || (lines.length ? '没有匹配过滤条件的日志' : '暂无日志输出') }}</pre>
    <div v-if="ended" class="dlog-ended">日志流已结束</div>
  </el-dialog>
</template>

<script>
import { ref, shallowRef, triggerRef, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { ElMessage } from 'element-plus'
import * as App from '../../../wailsjs/go/app/App'
import { EventsOn } from '../../../wailsjs/runtime/runtime'
import { filterLogLines } from '../../utils/dockerFormat'

const MAX_LINES = 5000
const TAIL_OPTIONS = [100, 200, 500, 1000, 5000]
const SINCE_OPTIONS = [
  { value: '', label: '全部时间' },
  { value: '5m', label: '最近 5 分钟' },
  { value: '30m', label: '最近 30 分钟' },
  { value: '1h', label: '最近 1 小时' },
  { value: '24h', label: '最近 24 小时' },
]

export default {
  name: 'DockerLogDialog',
  props: {
    modelValue: { type: Boolean, default: false },
    machineName: { type: String, default: '' },
    container: { type: Object, default: null },
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    const lines = shallowRef([])
    const streamId = ref('')
    const follow = ref(false)
    const streamFollow = ref(false)
    const ended = ref(false)
    const tailCount = ref(200)
    const sinceVal = ref('')
    const showTimestamps = ref(false)
    const wordWrap = ref(true)
    const searchQuery = ref('')
    const levelFilter = ref('all')
    const logRef = ref(null)
    let offLogs = null
    let offLogEnd = null
    let initialScrollPending = false

    const title = computed(() => (props.container ? `日志 · ${props.container.name || ''}` : '日志'))
    const filteredLines = computed(() =>
      filterLogLines(lines.value, { query: searchQuery.value, level: levelFilter.value }),
    )
    const text = computed(() => filteredLines.value.join('\n'))

    const appendLines = (batch) => {
      if (!batch || !batch.length) return
      const arr = lines.value
      for (let i = 0; i < batch.length; i++) {
        arr.push(batch[i])
      }
      if (arr.length > MAX_LINES) {
        arr.splice(0, arr.length - MAX_LINES)
      }
      triggerRef(lines)
    }

    const scrollToBottom = (force = false) => {
      if (!follow.value && !force) return
      nextTick(() => {
        const el = logRef.value
        if (el) el.scrollTop = el.scrollHeight
      })
    }

    const stopStream = async () => {
      const id = streamId.value
      streamId.value = ''
      if (id) {
        try {
          await App.StopContainerLogs(id)
        } catch {
          // 忽略停止失败
        }
      }
    }

    const startStream = async (tail, followMode) => {
      if (!props.machineName || !props.container?.id) return
      // 同一时间只保留一条日志流，避免快速切换容器/跟随开关时叠加 docker logs 进程。
      await stopStream()
      try {
        const id = await App.StartContainerLogs(props.machineName, props.container.id, {
          tail,
          timestamps: !!showTimestamps.value,
          follow: followMode,
          since: sinceVal.value || '',
        })
        streamId.value = id
        streamFollow.value = followMode
        initialScrollPending = tail > 0
        ended.value = false
      } catch (e) {
        ElMessage.error(String(e || '无法打开日志'))
      }
    }

    const reloadSnapshot = async () => {
      lines.value = []
      ended.value = false
      await startStream(tailCount.value, follow.value)
    }

    const onFollowChange = async (v) => {
      if (v) {
        // 打开弹窗时先一次性拉取；开启跟随时从当前时刻续流，避免重复加载已有行。
        await startStream(0, true)
      } else {
        await stopStream()
      }
    }

    const clear = () => {
      lines.value = []
    }

    const copy = async () => {
      try {
        await navigator.clipboard.writeText(text.value)
        ElMessage.success('已复制')
      } catch {
        ElMessage.error('复制失败')
      }
    }

    const exportLog = () => {
      const content = text.value
      if (!content) return
      const name = String(props.container?.name || 'container').replace(/[^\w.-]+/g, '_')
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${name}-${stamp}.log`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }

    const onVisible = (v) => {
      emit('update:modelValue', v)
      if (!v) {
        follow.value = false
        stopStream()
      }
    }

    const onClosed = () => {
      follow.value = false
      stopStream()
      lines.value = []
      ended.value = false
      streamFollow.value = false
      initialScrollPending = false
      searchQuery.value = ''
      levelFilter.value = 'all'
    }

    const onVisibilityChange = () => {
      if (!document.hidden) return
      // 窗口最小化/切后台后不保留 docker logs -f，避免远端守护进程持续做日志跟随。
      if (streamId.value) {
        follow.value = false
        stopStream()
      }
    }

    onMounted(() => {
      document.addEventListener('visibilitychange', onVisibilityChange)
      offLogs = EventsOn('docker:logs', (payload) => {
        if (!payload || payload.streamId !== streamId.value) return
        if (Array.isArray(payload.lines)) {
          appendLines(payload.lines)
        } else {
          appendLines([payload.line ?? ''])
        }
        scrollToBottom(initialScrollPending)
      })
      offLogEnd = EventsOn('docker:logs-end', (payload) => {
        if (!payload || payload.streamId !== streamId.value) return
        if (streamFollow.value) ended.value = true
        initialScrollPending = false
        streamId.value = ''
      })
    })

    onUnmounted(() => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      if (offLogs) offLogs()
      if (offLogEnd) offLogEnd()
      stopStream()
    })

    watch(
      () => [props.modelValue, props.container?.id],
      ([visible, id], [prevVisible, prevId]) => {
        if (visible && id) {
          if (prevId && prevId !== id) {
            lines.value = []
            ended.value = false
          }
          // 默认先一次性拉取；实时跟随由用户显式打开，避免打开弹窗即长期占用日志流。
          follow.value = false
          startStream(tailCount.value, false)
        } else if (!visible) {
          follow.value = false
          stopStream()
        }
      },
      { immediate: false },
    )

    return {
      lines,
      filteredLines,
      follow,
      ended,
      tailCount,
      tailOptions: TAIL_OPTIONS,
      sinceVal,
      sinceOptions: SINCE_OPTIONS,
      showTimestamps,
      wordWrap,
      searchQuery,
      levelFilter,
      logRef,
      title,
      text,
      onVisible,
      onClosed,
      onFollowChange,
      reloadSnapshot,
      clear,
      copy,
      exportLog,
    }
  },
}
</script>

<style scoped>
.dlog-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
}
.dlog-filter-bar {
  margin-bottom: 10px;
}
.dlog-select {
  width: 126px;
}
.dlog-search {
  width: 240px;
}
.dlog-count {
  font-family: var(--fd-mono, ui-monospace, Menlo, monospace);
  font-size: 11.5px;
  color: var(--fd-text-dim, #8a8f98);
}
.dlog-spacer { flex: 1; }
.dlog-body {
  margin: 0;
  padding: 10px 12px;
  height: 440px;
  overflow: auto;
  background: var(--fd-bg-inset, rgba(0,0,0,0.25));
  border: 1px solid var(--fd-border, rgba(255,255,255,0.08));
  border-radius: 6px;
  color: var(--fd-text, #d1d5db);
  font-family: var(--fd-mono, ui-monospace, Menlo, monospace);
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-all;
}
.dlog-body.is-nowrap {
  white-space: pre;
  word-break: normal;
}
.dlog-ended {
  margin-top: 6px;
  color: var(--fd-text-dim, #8a8f98);
  font-size: 12px;
}
</style>
