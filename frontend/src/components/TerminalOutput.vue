<template>
    <div class="terminal-wrapper">
        <div v-if="showInlineActions" class="terminal-inline-actions icon-actions icon-actions--sm">
            <el-tooltip content="清空" placement="bottom">
                <el-button size="small" circle @click="$emit('clear')">
                    <el-icon><Delete /></el-icon>
                </el-button>
            </el-tooltip>
            <el-tooltip content="刷新" placement="bottom">
                <el-button size="small" circle @click="$emit('refresh')">
                    <el-icon><Refresh /></el-icon>
                </el-button>
            </el-tooltip>
        </div>

        <transition name="progress-slide" appear>
            <div v-if="remoteFailure && !status.isRunning" class="failure-banner">
                <span class="failure-text">远程任务失败：{{ remoteFailure.machineName }}</span>
                <el-button size="small" type="warning" @click="$emit('open-failure-shell')">
                    进入 Shell
                </el-button>
            </div>
        </transition>

        <transition name="progress-slide" appear>
            <div v-if="status.isRunning" class="progress-section">
                <div class="progress-info">
                    <div class="progress-text">
                        <span class="project-name">{{ status.currentCommand }}</span>
                        <transition name="command-fade" mode="out-in">
                            <span v-if="status.currentStep" key="current" class="current-command">
                                正在执行: {{ status.currentStep }}
                            </span>
                            <span v-else key="waiting" class="current-command">
                                准备执行...
                            </span>
                        </transition>
                    </div>
                    <div v-if="stepProgressLabel" class="progress-stats">
                        {{ stepProgressLabel }}
                    </div>
                </div>
                <el-progress :percentage="progressPercentage" :status="progressStatus" :stroke-width="4"
                    :show-text="true" class="execution-progress" />
            </div>
        </transition>

        <div class="terminal-output" :class="{ 'is-virtual': useVirtual }" ref="terminalOutputRef" @scroll="onScroll">
            <div v-if="outputLines.length === 0" class="empty-output">
                <div class="empty-icon-box" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="4 17 10 11 4 5" />
                        <line x1="12" y1="19" x2="20" y2="19" />
                    </svg>
                </div>
                <div class="empty-title">等待命令输出</div>
                <div class="empty-hint">点击左侧任务卡片的 ▶ 执行，或点击预览图标干跑</div>
            </div>
            <template v-else>
                <div v-if="useVirtual" class="virtual-spacer" :style="{ height: topSpacerHeight + 'px' }"></div>
                <div v-for="item in visibleLines" :key="item.index" class="output-line" :class="{
                    'error-line': item.line.isError,
                    'success-line': item.line.isSuccess,
                    'progress-line': item.line.isProgress,
                }" v-html="renderLineHtml(item)">
                </div>
                <div v-if="useVirtual" class="virtual-spacer" :style="{ height: bottomSpacerHeight + 'px' }"></div>
            </template>
            <div ref="bottomMarker"></div>
        </div>

        <transition name="scroll-fab">
            <button
                v-if="!stickToBottom && outputLines.length > 0"
                type="button"
                class="scroll-bottom-fab"
                title="回到底部"
                @click="scrollToBottom(true)"
            >
                <el-icon :size="12"><ArrowDown /></el-icon>
                <span>回到底部</span>
            </button>
        </transition>
    </div>
</template>

<script>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { formatTaskStepProgress } from '../utils/taskProgress'

const LINE_HEIGHT = 22
const OVERSCAN = 20
// 常规任务输出（<= 2000 行）自然换行渲染，保证超长命令/URL/报错完整可见不被截断；
// 仅超大输出才切入虚拟滚动。
const VIRTUALIZE_THRESHOLD = 2000

export default {
    name: 'TerminalOutput',
    props: {
        status: { type: Object, required: true },
        outputLines: { type: Array, required: true },
        progressPercentage: { type: Number, required: true },
        progressStatus: { type: String, required: true },
        remoteFailure: { type: Object, default: null },
        searchQuery: { type: String, default: '' },
        activeMatchIndex: { type: Number, default: -1 },
        showInlineActions: { type: Boolean, default: false },
    },
    emits: ['search-matches', 'open-failure-shell', 'clear', 'refresh'],
    setup(props, { expose, emit }) {
        const terminalOutputRef = ref(null)
        const bottomMarker = ref(null)
        const scrollTop = ref(0)
        const containerHeight = ref(600)
        const stickToBottom = ref(true)
        let resizeObserver = null

        const stepProgressLabel = computed(() => formatTaskStepProgress(props.status))
        const useVirtual = computed(() => props.outputLines.length > VIRTUALIZE_THRESHOLD)

        const visibleRange = computed(() => {
            const total = props.outputLines.length
            if (total === 0) {
                return { start: 0, end: 0 }
            }
            if (!useVirtual.value) {
                return { start: 0, end: total }
            }
            const start = Math.max(0, Math.floor(scrollTop.value / LINE_HEIGHT) - OVERSCAN)
            const visibleCount = Math.ceil(containerHeight.value / LINE_HEIGHT) + OVERSCAN * 2
            const end = Math.min(total, start + visibleCount)
            return { start, end }
        })

        const matchLineIndices = computed(() => {
            const q = props.searchQuery.trim().toLowerCase()
            if (!q) return []
            const indices = []
            props.outputLines.forEach((line, index) => {
                const text = (line.raw || line.text || '').toLowerCase()
                if (text.includes(q)) indices.push(index)
            })
            return indices
        })

        const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

        const renderLineHtml = (item) => {
            const html = item.line.html || ''
            const q = props.searchQuery.trim()
            if (!q) return html
            const text = item.line.raw || item.line.text || ''
            if (!text.toLowerCase().includes(q.toLowerCase())) return html

            const regex = new RegExp(`(${escapeRegExp(q)})`, 'gi')
            const plain = text.replace(/</g, '&lt;').replace(/>/g, '&gt;')
            const highlighted = plain.replace(regex, '<mark class="search-highlight">$1</mark>')
            const isActive = matchLineIndices.value[props.activeMatchIndex] === item.index
            return isActive ? `<span class="search-active-line">${highlighted}</span>` : highlighted
        }

        const scrollToLine = (lineIndex) => {
            const el = terminalOutputRef.value
            if (!el || lineIndex < 0) return
            el.scrollTop = Math.max(0, lineIndex * LINE_HEIGHT - containerHeight.value / 2)
            scrollTop.value = el.scrollTop
            stickToBottom.value = false
        }

        watch(matchLineIndices, (indices) => {
            emit('search-matches', indices)
        }, { immediate: true })

        watch(() => props.activeMatchIndex, (idx) => {
            const lineIndex = matchLineIndices.value[idx]
            if (lineIndex !== undefined) scrollToLine(lineIndex)
        })

        const visibleLines = computed(() => {
            const { start, end } = visibleRange.value
            return props.outputLines.slice(start, end).map((line, offset) => ({
                index: start + offset,
                line,
            }))
        })

        const topSpacerHeight = computed(() => visibleRange.value.start * LINE_HEIGHT)
        const bottomSpacerHeight = computed(() => {
            const remaining = props.outputLines.length - visibleRange.value.end
            return Math.max(0, remaining * LINE_HEIGHT)
        })

        const isNearBottom = () => {
            const el = terminalOutputRef.value
            if (!el) {
                return true
            }
            return el.scrollHeight - el.scrollTop - el.clientHeight <= LINE_HEIGHT * 2
        }

        const scrollToBottom = (force = false) => {
            if (!force && !stickToBottom.value) {
                return
            }
            nextTick(() => {
                nextTick(() => {
                    const el = terminalOutputRef.value
                    if (!el) {
                        return
                    }
                    el.scrollTop = el.scrollHeight
                    scrollTop.value = el.scrollTop
                    stickToBottom.value = true
                })
            })
        }

        const onScroll = () => {
            const el = terminalOutputRef.value
            if (!el) {
                return
            }
            scrollTop.value = el.scrollTop
            stickToBottom.value = isNearBottom()
        }

        const updateContainerHeight = () => {
            if (terminalOutputRef.value) {
                containerHeight.value = terminalOutputRef.value.clientHeight
            }
        }

        const lastOutputSignature = computed(() => {
            const lines = props.outputLines
            if (lines.length === 0) {
                return '0'
            }
            const last = lines[lines.length - 1]
            return `${lines.length}:${last.raw}:${last.html}`
        })

        watch(lastOutputSignature, (signature, prevSignature) => {
            if (signature === '0') {
                stickToBottom.value = true
                scrollToBottom(true)
                return
            }
            if (signature === prevSignature) {
                return
            }
            if (stickToBottom.value) {
                scrollToBottom()
            }
        })

        watch(() => props.status.isRunning, (isRunning) => {
            if (isRunning && stickToBottom.value) {
                scrollToBottom()
            }
        })

        onMounted(() => {
            updateContainerHeight()
            if (typeof ResizeObserver !== 'undefined' && terminalOutputRef.value) {
                resizeObserver = new ResizeObserver(updateContainerHeight)
                resizeObserver.observe(terminalOutputRef.value)
            }
        })

        onUnmounted(() => {
            if (resizeObserver) {
                resizeObserver.disconnect()
                resizeObserver = null
            }
        })

        expose({
            terminalOutputRef,
            scrollToBottom: () => scrollToBottom(true),
            resetScroll: () => {
                stickToBottom.value = true
                scrollToBottom(true)
            },
        })

        return {
            terminalOutputRef,
            bottomMarker,
            stickToBottom,
            scrollToBottom,
            useVirtual,
            visibleLines,
            topSpacerHeight,
            bottomSpacerHeight,
            onScroll,
            renderLineHtml,
            stepProgressLabel,
        }
    }
}
</script>

<style scoped>
.terminal-wrapper {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    background: var(--term-bg);
    position: relative;
}

.terminal-inline-actions {
    position: absolute;
    top: 8px;
    right: 12px;
    z-index: 5;
    display: flex;
    gap: 3px;
    padding: 0;
    border-radius: 0;
    background: transparent;
    backdrop-filter: none;
    box-shadow: none;
}

.terminal-output {
    flex: 1;
    min-height: 0;
    margin: 0;
    padding: 12px 18px 24px;
    background: var(--term-bg);
    color: var(--term-fg);
    font-family: var(--font-mono);
    font-size: 12.5px;
    line-height: 22px;
    overflow-y: auto;
    white-space: pre-wrap;
    border: none;
    border-radius: 0;
    box-shadow: none;
    box-sizing: border-box;
}

.error-line {
    color: var(--term-red);
}

.success-line {
    color: var(--term-green);
}

.progress-line {
    color: var(--term-cyan);
    font-weight: 500;
}

.empty-output {
    height: 100%;
    min-height: 240px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: var(--term-dim);
    text-align: center;
    user-select: none;
}

.empty-icon-box {
    width: 40px;
    height: 40px;
    border-radius: 10px;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--term-fg) 6%, transparent);
    border: 1px solid var(--term-border);
    color: var(--term-dim);
    margin-bottom: 2px;
}

.empty-icon-box svg {
    width: 18px;
    height: 18px;
}

.empty-title {
    font-family: var(--font-sans, inherit);
    font-size: 13px;
    font-weight: 500;
    color: var(--term-fg);
    opacity: 0.82;
}

.empty-hint {
    font-family: var(--font-sans, inherit);
    font-size: 12px;
    color: var(--term-dim);
    opacity: 0.78;
}

.failure-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 14px;
    margin: 10px 16px 0;
    border: 1px solid color-mix(in srgb, var(--warning, #fbbf24) 40%, transparent);
    border-radius: 8px;
    background: color-mix(in srgb, var(--warning, #fbbf24) 10%, transparent);
}

.failure-text {
    font-size: 12.5px;
    color: var(--term-fg);
}

.progress-section {
    flex-shrink: 0;
    padding: 10px 18px;
    background: color-mix(in oklch, var(--term-bg) 94%, white);
    border-bottom: 1px solid var(--term-border);
}

.progress-info {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    margin-bottom: 6px;
}

.progress-text {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
}

.project-name {
    font-weight: 600;
    color: var(--term-fg);
    font-size: 13px;
    flex-shrink: 0;
}

.current-command {
    font-size: 12px;
    font-family: var(--font-mono);
    color: var(--term-dim);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.progress-stats {
    font-size: 11.5px;
    font-family: var(--font-mono);
    color: var(--term-dim);
    font-weight: 500;
    flex-shrink: 0;
}

.execution-progress {
    margin: 0;
}

.execution-progress :deep(.el-progress__text) {
    color: var(--term-dim);
    font-family: var(--font-mono);
    font-size: 11.5px;
    min-width: 36px;
}

.execution-progress :deep(.el-progress-bar__outer) {
    background: var(--term-border);
}

.execution-progress :deep(.el-progress-bar__inner) {
    background: var(--accent);
}

.virtual-spacer {
    width: 100%;
    flex-shrink: 0;
}

.output-line {
    min-height: 22px;
    line-height: 22px;
    margin-bottom: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    word-break: break-word;
}

.terminal-output.is-virtual {
    overflow-x: auto;
}

.terminal-output.is-virtual .output-line {
    height: 22px;
    white-space: pre;
    overflow-wrap: normal;
    word-break: normal;
}

.scroll-bottom-fab {
    position: absolute;
    right: 18px;
    bottom: 14px;
    z-index: 6;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 11px;
    border-radius: 9999px;
    border: 1px solid var(--border-strong, var(--term-border));
    background: color-mix(in srgb, var(--surface) 92%, transparent);
    backdrop-filter: blur(8px);
    color: var(--fg);
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.28);
    transition: background-color var(--dur-instant, 90ms) ease,
        border-color var(--dur-instant, 90ms) ease,
        transform var(--dur-instant, 90ms) ease;
}

.scroll-bottom-fab:hover {
    border-color: var(--accent);
    color: var(--accent);
}

.scroll-bottom-fab:active {
    transform: scale(0.96);
}

.scroll-fab-enter-active,
.scroll-fab-leave-active {
    transition: opacity 140ms ease, transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
}

.scroll-fab-enter-from,
.scroll-fab-leave-to {
    opacity: 0;
    transform: translateY(6px);
}

:deep(.search-active-line) {
    outline: 1px solid var(--term-amber);
}
</style>
