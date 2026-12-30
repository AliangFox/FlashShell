<template>
    <div class="panel-section subproject-section task-left-panel">
        <!-- 顶部：Workspace 风格项目切换器 + 刷新按钮 -->
        <div
            class="section-header tl-head"
            @dblclick="onChromeTitleDblActivate"
            @mousedown="onChromeTitlePointerDown"
        >
            <div ref="switcherRef" class="project-switcher-wrap" @mousedown.stop @dblclick.stop>
                <button
                    type="button"
                    class="project-switcher"
                    :class="{
                        'is-open': projectMenuOpen,
                        'is-single': projects.length <= 1,
                        'is-locked': status.isRunning,
                    }"
                    :aria-expanded="projectMenuOpen ? 'true' : 'false'"
                    :title="selectedProject?.name || '选择项目'"
                    @click="toggleProjectMenu"
                >
                    <span class="project-badge" aria-hidden="true">{{ projectInitial }}</span>
                    <span class="project-name-text">{{ selectedProject?.name || '未选择项目' }}</span>
                    <span v-if="subProjects.length > 0" class="project-count">{{ subProjects.length }}</span>
                    <el-icon v-if="projects.length > 1" class="switcher-caret" :class="{ open: projectMenuOpen }">
                        <ArrowDown />
                    </el-icon>
                </button>

                <transition name="menu-pop">
                    <div v-if="projectMenuOpen && projects.length > 1" class="project-menu" role="listbox">
                        <div class="project-menu-header">
                            <span>切换项目</span>
                            <span class="project-menu-total">{{ projects.length }}</span>
                        </div>
                        <div class="project-menu-list">
                            <button
                                v-for="project in projects"
                                :key="project.name"
                                type="button"
                                role="option"
                                class="project-menu-item"
                                :class="{ active: project.name === selectedProject?.name }"
                                :aria-selected="project.name === selectedProject?.name"
                                @click="onSelectProject(project.name)"
                            >
                                <span class="menu-item-badge">{{ (project.name || '?').slice(0, 1).toUpperCase() }}</span>
                                <span class="menu-item-name" :title="project.name">{{ project.name }}</span>
                                <el-icon v-if="project.name === selectedProject?.name" class="menu-item-check">
                                    <Check />
                                </el-icon>
                            </button>
                        </div>
                    </div>
                </transition>
            </div>

            <div class="header-actions" @click.stop @mousedown.stop>
                <el-tooltip content="刷新配置文件" placement="bottom">
                    <button
                        type="button"
                        class="head-icon-btn"
                        :disabled="status.isRunning"
                        aria-label="刷新配置文件"
                        @click="onRefresh"
                    >
                        <el-icon :size="14"><Refresh /></el-icon>
                    </button>
                </el-tooltip>
            </div>
        </div>

        <!-- 轻量任务搜索框（任务较多或已输入时展示） -->
        <div v-if="subProjects.length >= 4 || filterQuery" class="tl-search">
            <div class="search-field">
                <el-icon class="search-icon" :size="13"><Search /></el-icon>
                <input
                    v-model="filterQuery"
                    type="text"
                    class="search-input"
                    placeholder="筛选任务或命令..."
                    @keydown.esc="filterQuery = ''"
                />
                <span v-if="filterQuery" class="search-hit">{{ filteredSubProjects.length }}/{{ subProjects.length }}</span>
                <button
                    v-if="filterQuery"
                    type="button"
                    class="search-clear"
                    title="清空筛选"
                    aria-label="清空筛选"
                    @click="filterQuery = ''"
                >
                    <el-icon :size="12"><Close /></el-icon>
                </button>
            </div>
        </div>

        <!-- 任务卡片列表 -->
        <div v-if="filteredSubProjects.length > 0" class="subproject-list tree">
            <div
                v-for="subProject in filteredSubProjects"
                :key="subProject.name"
                :ref="(el) => setBlockRef(subProject.name, el)"
                class="subproject-block sp-card"
                :class="{
                    expanded: !!expandedSubProjects[subProject.name],
                    running: isSubProjectRunning(subProject),
                }"
            >
                <div class="subproject-row sp-row">
                    <button
                        type="button"
                        class="row-main"
                        @click="onToggleSub(subProject.name)"
                    >
                        <el-icon class="chevron chev" :class="{ open: !!expandedSubProjects[subProject.name] }">
                            <ArrowRight />
                        </el-icon>
                        <div class="row-text sp-main">
                            <div class="sp-title-line">
                                <span class="subproject-name sp-name" :title="subProject.name">{{ subProject.name }}</span>
                            </div>
                            <div
                                v-if="cleanDesc(subProject.description)"
                                class="subproject-desc sp-desc"
                                :title="cleanDesc(subProject.description)"
                            >
                                {{ cleanDesc(subProject.description) }}
                            </div>
                            <div class="sp-meta-row">
                                <span class="sp-count-chip">{{ subProject.stepCount }} 个命令</span>
                                <span v-if="isSubProjectRunning(subProject)" class="sp-running-chip">
                                    <i class="sp-pulse-dot" />
                                    执行中
                                </span>
                            </div>
                            <div
                                v-if="nextTargets(subProject).length > 0"
                                class="sp-chain-row"
                                :title="chainTooltip(subProject)"
                            >
                                <span class="sp-chain-arrow" aria-hidden="true">↳</span>
                                <span class="sp-chain-target">{{ nextTargets(subProject).join(' → ') }}</span>
                                <span v-if="subProject.nextDelay > 0" class="sp-chain-delay">{{ subProject.nextDelay }}s</span>
                            </div>
                        </div>
                    </button>

                    <div class="card-actions" @click.stop>
                        <el-tooltip content="干跑（仅预览不执行）" placement="top">
                            <button
                                type="button"
                                class="card-act-btn dry-btn"
                                :disabled="status.isRunning"
                                aria-label="干跑"
                                @click="$emit('dry-run-sub', subProject)"
                            >
                                <el-icon :size="13"><Document /></el-icon>
                            </button>
                        </el-tooltip>

                        <el-tooltip v-if="isSubProjectRunning(subProject)" content="停止执行" placement="top">
                            <button
                                type="button"
                                class="card-act-btn stop-btn"
                                aria-label="停止执行"
                                @click="$emit('stop-sub', subProject)"
                            >
                                <el-icon :size="13"><VideoPause /></el-icon>
                            </button>
                        </el-tooltip>
                        <el-tooltip v-else content="执行任务" placement="top">
                            <button
                                type="button"
                                class="card-act-btn run-btn"
                                :disabled="status.isRunning"
                                aria-label="执行任务"
                                @click="$emit('execute-sub', subProject)"
                            >
                                <el-icon :size="13"><VideoPlay /></el-icon>
                            </button>
                        </el-tooltip>
                    </div>
                </div>

                <!-- 展开的命令列表 -->
                <div
                    class="fd-collapse-grid"
                    :class="{ 'is-open': !!expandedSubProjects[subProject.name] }"
                    :inert="!expandedSubProjects[subProject.name] || undefined"
                >
                    <div class="fd-collapse-inner">
                        <div class="commands-tree cmd-list">
                            <div
                                v-for="command in subProject.commands"
                                :key="command.name"
                                :ref="(el) => setCmdRef(`${subProject.name}-${command.name}`, el)"
                                class="command-block"
                                :class="{ open: !!expandedCommands[`${subProject.name}-${command.name}`] }"
                            >
                                <div class="command-row cmd-row">
                                    <button
                                        type="button"
                                        class="row-main cmd-main-btn"
                                        @click="onToggleCmd(subProject.name, command.name)"
                                    >
                                        <el-icon class="chevron sm" :class="{ open: !!expandedCommands[`${subProject.name}-${command.name}`] }">
                                            <ArrowRight />
                                        </el-icon>
                                        <div class="row-text">
                                            <div class="command-name" :title="command.name">{{ command.name }}</div>
                                            <div class="command-meta">
                                                <span class="cmd-badge" :class="commandBadgeClass(command.type)">
                                                    {{ getCommandTypeText(command.type) }}
                                                </span>
                                                <span v-if="command.parallel" class="cmd-badge is-warn">并行</span>
                                                <span class="cmd-step-count">{{ command.steps?.length || 0 }} 步骤</span>
                                            </div>
                                        </div>
                                    </button>
                                    <div class="cmd-actions" @click.stop>
                                        <el-tooltip content="仅执行此命令" placement="top">
                                            <button
                                                type="button"
                                                class="card-act-btn run-btn sm"
                                                :disabled="status.isRunning"
                                                aria-label="仅执行此命令"
                                                @click="$emit('execute-cmd', { subProject, command })"
                                            >
                                                <el-icon :size="12"><VideoPlay /></el-icon>
                                            </button>
                                        </el-tooltip>
                                    </div>
                                </div>

                                <!-- 展开的步骤明细 -->
                                <div
                                    class="fd-collapse-grid"
                                    :class="{ 'is-open': !!expandedCommands[`${subProject.name}-${command.name}`] }"
                                    :inert="!expandedCommands[`${subProject.name}-${command.name}`] || undefined"
                                >
                                    <div class="fd-collapse-inner">
                                        <div class="steps-list step-list">
                                            <div v-for="(step, index) in command.steps" :key="index" class="step-item">
                                                <span class="step-number s-num">{{ index + 1 }}</span>
                                                <div class="step-content s-cmd">
                                                    <div class="step-command" :title="stepDisplay(step)">{{ stepDisplay(step) }}</div>
                                                    <div v-if="stepMeta(step)" class="step-meta">{{ stepMeta(step) }}</div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <div v-else-if="subProjects.length > 0 && filterQuery" class="tl-empty">
            <span>没有匹配「{{ filterQuery }}」的任务</span>
            <button type="button" class="tl-empty-reset" @click="filterQuery = ''">清空筛选</button>
        </div>
        <div v-else class="tl-empty">
            <span>请选择项目查看可执行任务</span>
        </div>
    </div>
</template>

<script>
import { ElMessage } from 'element-plus'
import { ArrowDown, ArrowRight, Check, Close, Document, Refresh, Search, VideoPause, VideoPlay } from '@element-plus/icons-vue'
import { onChromeTitleDblActivate, onChromeTitlePointerDown } from '../utils/windowChrome'

export default {
    name: 'SubProjectList',
    components: { ArrowDown, ArrowRight, Check, Close, Document, Refresh, Search, VideoPause, VideoPlay },
    props: {
        selectedProject: { type: Object, default: null },
        projects: { type: Array, default: () => [] },
        subProjects: { type: Array, required: true },
        expandedSubProjects: { type: Object, required: true },
        expandedCommands: { type: Object, required: true },
        status: { type: Object, required: true },
        getCommandTagType: { type: Function, required: true },
        getCommandTypeText: { type: Function, required: true },
        isSubProjectRunning: { type: Function, required: true }
    },
    emits: ['toggle-sub', 'toggle-cmd', 'execute-sub', 'execute-cmd', 'stop-sub', 'dry-run-sub', 'select-project', 'refresh'],
    data() {
        return {
            projectMenuOpen: false,
            filterQuery: '',
        }
    },
    computed: {
        projectInitial() {
            const name = String(this.selectedProject?.name || '').trim()
            return name ? name.slice(0, 1).toUpperCase() : 'P'
        },
        filteredSubProjects() {
            const list = this.subProjects || []
            const q = this.filterQuery.trim().toLowerCase()
            if (!q) return list
            return list.filter((sp) => {
                if (String(sp.name || '').toLowerCase().includes(q)) return true
                if (String(sp.description || '').toLowerCase().includes(q)) return true
                return (sp.commands || []).some((c) => String(c.name || '').toLowerCase().includes(q))
            })
        },
    },
    watch: {
        selectedProject() {
            this.projectMenuOpen = false
            this.filterQuery = ''
        },
    },
    created() {
        // 不要放进 data：function ref 会反复赋值，放响应式里会把展开交互打挂
        this.blockRefs = Object.create(null)
        this.cmdRefs = Object.create(null)
    },
    mounted() {
        document.addEventListener('pointerdown', this.onDocPointerDown, true)
        window.addEventListener('keydown', this.onWindowKeydown)
    },
    beforeUnmount() {
        document.removeEventListener('pointerdown', this.onDocPointerDown, true)
        window.removeEventListener('keydown', this.onWindowKeydown)
    },
    methods: {
        onChromeTitleDblActivate,
        onChromeTitlePointerDown,
        toggleProjectMenu() {
            if ((this.projects || []).length <= 1) return
            if (this.status?.isRunning) {
                ElMessage.warning('任务执行中，请先停止后再切换项目')
                return
            }
            this.projectMenuOpen = !this.projectMenuOpen
        },
        onDocPointerDown(event) {
            if (!this.projectMenuOpen) return
            const wrap = this.$refs.switcherRef
            if (wrap && !wrap.contains(event.target)) {
                this.projectMenuOpen = false
            }
        },
        onWindowKeydown(event) {
            if (event.key === 'Escape' && this.projectMenuOpen) {
                this.projectMenuOpen = false
            }
        },
        cleanDesc(desc) {
            return String(desc || '').replace(/^\s*[>›·•-]+\s*/, '').trim()
        },
        nextTargets(subProject) {
            const raw = subProject?.next
            if (Array.isArray(raw)) return raw.map((s) => String(s || '').trim()).filter(Boolean)
            if (typeof raw === 'string' && raw.trim()) return [raw.trim()]
            return []
        },
        chainTooltip(subProject) {
            const list = this.nextTargets(subProject)
            if (!list.length) return ''
            const delay = Number(subProject?.nextDelay) || 0
            return delay > 0
                ? `执行成功后休眠 ${delay} 秒，自动关联执行：${list.join(' → ')}`
                : `执行成功后自动关联执行：${list.join(' → ')}`
        },
        commandBadgeClass(type) {
            const tagType = this.getCommandTagType?.(type) || ''
            if (tagType === 'success') return 'is-success'
            if (tagType === 'warning') return 'is-warn'
            if (tagType === 'danger') return 'is-danger'
            if (tagType === 'primary') return 'is-accent'
            return 'is-neutral'
        },
        setBlockRef(name, el) {
            if (el) this.blockRefs[name] = el
            else delete this.blockRefs[name]
        },
        setCmdRef(key, el) {
            if (el) this.cmdRefs[key] = el
            else delete this.cmdRefs[key]
        },
        scrollElIntoList(el) {
            if (!el || typeof el.scrollIntoView !== 'function') return
            requestAnimationFrame(() => {
                el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
            })
        },
        onToggleSub(name) {
            const willExpand = !this.expandedSubProjects[name]
            this.$emit('toggle-sub', name)
            if (!willExpand) return
            this.$nextTick(() => {
                this.scrollElIntoList(this.blockRefs[name])
            })
        },
        onToggleCmd(subName, cmdName) {
            const key = `${subName}-${cmdName}`
            const willExpand = !this.expandedCommands[key]
            this.$emit('toggle-cmd', subName, cmdName)
            if (!willExpand) return
            this.$nextTick(() => {
                this.scrollElIntoList(this.cmdRefs[key])
            })
        },
        onSelectProject(name) {
            this.projectMenuOpen = false
            if (!name || name === this.selectedProject?.name) return
            if (this.status?.isRunning) {
                ElMessage.warning('任务执行中，请先停止后再切换项目')
                return
            }
            const project = (this.projects || []).find((p) => p.name === name)
            if (project) this.$emit('select-project', project)
        },
        onRefresh() {
            if (this.status?.isRunning) {
                ElMessage.warning('任务执行中，请先停止后再刷新配置')
                return
            }
            this.$emit('refresh')
        },
        stepDisplay(step) {
            if (typeof step === 'string') return step
            return step?.command || step?.cmd || ''
        },
        stepMeta(step) {
            if (typeof step === 'string') return ''
            const parts = []
            if (step?.when) parts.push(`when: ${step.when}`)
            if (step?.onFail && step.onFail !== 'abort') parts.push(`on_fail: ${step.onFail}`)
            if (step?.retry > 0) parts.push(`retry: ${step.retry}`)
            return parts.join(' · ')
        }
    }
}
</script>

<style scoped>
.task-left-panel {
    padding: 0;
    border-bottom: none;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    color: var(--fg);
    height: 100%;
    min-height: 0;
}

/* 顶部项目切换栏 */
.tl-head {
    display: flex;
    align-items: center;
    gap: 6px;
    height: var(--chrome-size, 40px);
    min-height: var(--chrome-size, 40px);
    padding: 0 10px;
    border-bottom: 1px solid var(--border);
    background: var(--bg);
    flex-shrink: 0;
    box-sizing: border-box;
}

.project-switcher-wrap {
    position: relative;
    flex: 1;
    min-width: 0;
    --wails-draggable: no-drag;
}

.project-switcher {
    width: 100%;
    height: 28px;
    padding: 0 8px 0 6px;
    display: flex;
    align-items: center;
    gap: 7px;
    border: 1px solid transparent;
    border-radius: var(--radius-sm, 6px);
    background: transparent;
    color: var(--fg);
    cursor: pointer;
    text-align: left;
    transition: background-color var(--dur-instant, 90ms) var(--ease-standard, ease),
        border-color var(--dur-instant, 90ms) var(--ease-standard, ease);
}

.project-switcher:hover:not(.is-single):not(.is-locked),
.project-switcher.is-open {
    background: var(--surface);
    border-color: var(--border);
}

.project-switcher.is-single {
    cursor: default;
}

.project-switcher.is-locked {
    opacity: 0.7;
    cursor: not-allowed;
}

.project-badge {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    border-radius: 5px;
    background: color-mix(in srgb, var(--accent) 16%, transparent);
    color: var(--accent);
    font-size: 11px;
    font-weight: 700;
    font-family: var(--font-mono);
    line-height: 1;
}

.project-name-text {
    flex: 1;
    min-width: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--fg);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.project-count {
    flex-shrink: 0;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--muted);
    padding: 0 5px;
    height: 16px;
    line-height: 16px;
    border-radius: 9999px;
    background: var(--surface-2);
}

.switcher-caret {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--muted);
    transition: transform var(--dur-fast, 140ms) var(--ease-standard, ease);
}

.switcher-caret.open {
    transform: rotate(180deg);
    color: var(--fg);
}

/* 项目下拉菜单 */
.project-menu {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    right: 0;
    min-width: 180px;
    z-index: 60;
    background: var(--surface);
    border: 1px solid var(--border-strong, var(--border));
    border-radius: var(--radius-md, 8px);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
    padding: 4px;
}

.project-menu-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 8px 5px;
    font-size: 11px;
    font-weight: 500;
    color: var(--muted);
}

.project-menu-total {
    font-family: var(--font-mono);
    font-size: 10px;
}

.project-menu-list {
    max-height: 260px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.project-menu-item {
    width: 100%;
    height: 30px;
    padding: 0 8px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--fg-2);
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12.5px;
    cursor: pointer;
    text-align: left;
    transition: background-color var(--dur-instant, 90ms) var(--ease-standard, ease),
        color var(--dur-instant, 90ms) var(--ease-standard, ease);
}

.project-menu-item:hover {
    background: var(--surface-2);
    color: var(--fg);
}

.project-menu-item.active {
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    color: var(--accent);
    font-weight: 600;
}

.menu-item-badge {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
    border-radius: 4px;
    display: grid;
    place-items: center;
    font-size: 10.5px;
    font-weight: 600;
    font-family: var(--font-mono);
    background: var(--surface-2);
    color: var(--muted);
}

.project-menu-item.active .menu-item-badge {
    background: color-mix(in srgb, var(--accent) 20%, transparent);
    color: var(--accent);
}

.menu-item-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.menu-item-check {
    flex-shrink: 0;
    font-size: 13px;
    color: var(--accent);
}

.menu-pop-enter-active,
.menu-pop-leave-active {
    transition: opacity 120ms ease, transform 120ms cubic-bezier(0.22, 1, 0.36, 1);
}

.menu-pop-enter-from,
.menu-pop-leave-to {
    opacity: 0;
    transform: translateY(-4px) scale(0.98);
}

.header-actions {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    --wails-draggable: no-drag;
}

.head-icon-btn {
    width: 26px;
    height: 26px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    color: var(--muted);
    display: grid;
    place-items: center;
    cursor: pointer;
    transition: background-color var(--dur-instant, 90ms) var(--ease-standard, ease),
        color var(--dur-instant, 90ms) var(--ease-standard, ease),
        transform var(--dur-instant, 90ms) var(--ease-standard, ease);
}

.head-icon-btn:hover:not(:disabled) {
    background: var(--surface-2);
    color: var(--fg);
}

.head-icon-btn:active:not(:disabled) {
    transform: scale(0.95);
}

.head-icon-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}

/* 顶部搜索栏 */
.tl-search {
    padding: 8px 10px 4px;
    flex-shrink: 0;
}

.search-field {
    height: 28px;
    padding: 0 8px;
    display: flex;
    align-items: center;
    gap: 6px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm, 6px);
    transition: border-color var(--dur-instant, 90ms) var(--ease-standard, ease);
}

.search-field:focus-within {
    border-color: var(--accent);
}

.search-icon {
    color: var(--muted);
    flex-shrink: 0;
}

.search-input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    color: var(--fg);
    font-size: 12px;
    line-height: 1;
}

.search-input::placeholder {
    color: var(--muted);
}

.search-hit {
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--muted);
    flex-shrink: 0;
}

.search-clear {
    width: 18px;
    height: 18px;
    padding: 0;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--muted);
    display: grid;
    place-items: center;
    cursor: pointer;
    flex-shrink: 0;
}

.search-clear:hover {
    background: var(--surface-2);
    color: var(--fg);
}

/* 卡片列表容器 */
.tree {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 8px 10px 14px;
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.sp-card {
    position: relative;
    flex-shrink: 0;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md, 8px);
    transition: border-color var(--dur-fast, 140ms) var(--ease-standard, ease),
        background-color var(--dur-fast, 140ms) var(--ease-standard, ease);
    overflow: hidden;
}

.sp-card:hover {
    border-color: var(--border-strong, var(--border));
}

.sp-card.expanded {
    border-color: color-mix(in srgb, var(--border-strong, var(--border)) 85%, var(--accent) 15%);
}

.sp-card.running {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
    background: color-mix(in srgb, var(--accent) 5%, var(--surface));
}

.sp-card.running::before {
    content: "";
    position: absolute;
    left: 0;
    top: 6px;
    bottom: 6px;
    width: 2.5px;
    border-radius: 0 2px 2px 0;
    background: var(--accent);
}

.sp-row {
    position: relative;
    display: flex;
    align-items: flex-start;
    padding: 0;
    border-radius: 0;
}

.sp-row:hover {
    background: transparent;
}

.row-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: flex-start;
    gap: 6px;
    padding: 9px 10px 9px 9px;
    border: none;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
}

.chevron,
.chev {
    width: 13px;
    height: 13px;
    margin-top: 3px;
    flex-shrink: 0;
    color: var(--muted);
    transition: transform var(--dur-fast, 140ms) var(--ease-standard, ease),
        color var(--dur-fast, 140ms) var(--ease-standard, ease);
}

.chevron.open,
.chev.open {
    transform: rotate(90deg);
    color: var(--fg-2);
}

.row-text,
.sp-main {
    min-width: 0;
    flex: 1;
    overflow: hidden;
}

.sp-title-line {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    /* 仅为右上角常驻执行按钮预留最小空间，避免挤压下方描述与关联行 */
    padding-right: 28px;
}

.sp-name {
    font-size: 13px;
    line-height: 1.38;
    font-weight: 600;
    color: var(--fg);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    word-break: break-word;
    white-space: normal;
}

.sp-desc {
    font-size: 11.5px;
    line-height: 1.4;
    color: var(--muted);
    margin-top: 2px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.sp-meta-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 5px;
}

.sp-count-chip {
    font-family: var(--font-mono);
    font-size: 10.5px;
    line-height: 1;
    color: var(--muted);
}

.sp-running-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    font-weight: 500;
    color: var(--accent);
}

.sp-pulse-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent);
    animation: sp-pulse 1.2s ease-in-out infinite;
}

.sp-chain-row {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-top: 4px;
    padding: 2px 6px;
    border-radius: 5px;
    background: color-mix(in srgb, var(--accent) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--accent) 20%, transparent);
    font-size: 10.5px;
    line-height: 1.35;
    color: var(--fg-2);
    max-width: 100%;
    overflow: hidden;
}

.sp-chain-arrow {
    color: var(--accent);
    font-weight: 600;
    flex-shrink: 0;
}

.sp-chain-target {
    white-space: normal;
    word-break: break-word;
    min-width: 0;
    flex: 1;
}

.sp-chain-delay {
    flex-shrink: 0;
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--accent);
    opacity: 0.9;
}

@keyframes sp-pulse {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.4; transform: scale(0.82); }
}

/* 卡片右侧动作按钮：右上角悬浮，平时仅占 1 个按钮位，hover 时干跑按钮向左浮现 */
.card-actions {
    position: absolute;
    top: 7px;
    right: 7px;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0;
    border-radius: 6px;
}

.sp-card:hover .card-actions,
.sp-card.expanded .card-actions {
    padding-left: 4px;
    background: color-mix(in srgb, var(--surface) 92%, transparent);
}

.card-act-btn {
    width: 24px;
    height: 24px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 6px;
    display: grid;
    place-items: center;
    cursor: pointer;
    transition: background-color var(--dur-instant, 90ms) var(--ease-standard, ease),
        color var(--dur-instant, 90ms) var(--ease-standard, ease),
        border-color var(--dur-instant, 90ms) var(--ease-standard, ease),
        transform var(--dur-instant, 90ms) var(--ease-standard, ease);
}

.card-act-btn:active:not(:disabled) {
    transform: scale(0.94);
}

.card-act-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
}

.card-act-btn.dry-btn {
    display: none;
    background: var(--surface);
    color: var(--muted);
    border-color: var(--border);
}

.sp-card:hover .card-act-btn.dry-btn,
.sp-card.expanded .card-act-btn.dry-btn,
.card-act-btn.dry-btn:focus-visible {
    display: grid;
}

.card-act-btn.dry-btn:hover:not(:disabled) {
    background: var(--surface-2);
    color: var(--fg);
}

.card-act-btn.run-btn {
    background: var(--surface-2);
    color: var(--fg-2);
    border-color: var(--border);
}

.sp-card:hover .card-act-btn.run-btn:not(:disabled) {
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    border-color: color-mix(in srgb, var(--accent) 32%, transparent);
    color: var(--accent);
}

.card-act-btn.run-btn:hover:not(:disabled) {
    background: var(--accent) !important;
    border-color: var(--accent) !important;
    color: var(--on-accent, #ffffff) !important;
}

.card-act-btn.stop-btn {
    background: color-mix(in srgb, var(--danger, #f87171) 16%, transparent);
    border-color: color-mix(in srgb, var(--danger, #f87171) 35%, transparent);
    color: var(--danger, #f87171);
}

.card-act-btn.stop-btn:hover {
    background: var(--danger, #f87171);
    color: #ffffff;
}

.card-act-btn.sm {
    width: 22px;
    height: 22px;
}

/* 展开的命令区 */
.commands-tree {
    margin: 0;
    padding: 6px 8px 8px;
    border-top: 1px solid var(--border);
    border-left: none;
    background: color-mix(in srgb, var(--surface-2) 45%, transparent);
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.command-block {
    border-radius: 6px;
}

.cmd-row {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0;
    border-radius: 6px;
    transition: background-color var(--dur-instant, 90ms) var(--ease-standard, ease);
}

.cmd-row:hover {
    background: color-mix(in srgb, var(--fg) 5%, transparent);
}

.cmd-main-btn {
    padding: 6px 4px 6px 6px;
    gap: 6px;
}

.chevron.sm {
    width: 12px;
    height: 12px;
    margin-top: 2px;
}

.command-name {
    font-size: 12.5px;
    line-height: 1.35;
    font-weight: 500;
    color: var(--fg-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.command-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    margin-top: 3px;
}

.cmd-badge {
    display: inline-flex;
    align-items: center;
    height: 17px;
    padding: 0 5px;
    border-radius: 4px;
    font-size: 10.5px;
    font-weight: 500;
    line-height: 1;
    background: var(--surface-2);
    color: var(--fg-2);
    border: 1px solid var(--border);
}

.cmd-badge.is-success {
    background: color-mix(in srgb, var(--success, #34d399) 12%, transparent);
    border-color: color-mix(in srgb, var(--success, #34d399) 28%, transparent);
    color: var(--success, #34d399);
}

.cmd-badge.is-warn {
    background: color-mix(in srgb, var(--warning, #fbbf24) 12%, transparent);
    border-color: color-mix(in srgb, var(--warning, #fbbf24) 28%, transparent);
    color: var(--warning, #fbbf24);
}

.cmd-badge.is-danger {
    background: color-mix(in srgb, var(--danger, #f87171) 12%, transparent);
    border-color: color-mix(in srgb, var(--danger, #f87171) 28%, transparent);
    color: var(--danger, #f87171);
}

.cmd-badge.is-accent {
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    border-color: color-mix(in srgb, var(--accent) 28%, transparent);
    color: var(--accent);
}

.cmd-step-count {
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--muted);
}

.cmd-actions {
    flex-shrink: 0;
    padding-right: 4px;
    opacity: 0;
    transition: opacity var(--dur-instant, 90ms) var(--ease-standard, ease);
}

.cmd-row:hover .cmd-actions,
.cmd-actions:focus-within {
    opacity: 1;
}

/* 展开的步骤列表：等宽代码槽 */
.steps-list {
    margin: 4px 4px 2px 18px;
    padding: 5px 6px;
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.step-item {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    padding: 3px 4px;
    border-radius: 4px;
    font-family: var(--font-mono);
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--muted);
}

.step-item:hover {
    background: var(--surface-2);
    color: var(--fg-2);
}

.step-number,
.s-num {
    min-width: 14px;
    text-align: right;
    color: var(--muted);
    opacity: 0.7;
    font-size: 10.5px;
    user-select: none;
    flex-shrink: 0;
}

.step-content {
    flex: 1;
    min-width: 0;
}

.step-command {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--fg-2);
}

.step-meta {
    font-size: 10.5px;
    color: var(--muted);
    margin-top: 1px;
}

/* 空状态 */
.tl-empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 24px 16px;
    color: var(--muted);
    font-size: 12px;
    text-align: center;
}

.tl-empty-reset {
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--fg-2);
    border-radius: 6px;
    padding: 4px 10px;
    font-size: 11.5px;
    cursor: pointer;
}

.tl-empty-reset:hover {
    border-color: var(--accent);
    color: var(--accent);
}
</style>
