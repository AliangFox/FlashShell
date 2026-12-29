import test from 'node:test'
import assert from 'node:assert/strict'
import {
  formatUptimeZh,
  stateLabel,
  portText,
  searchMatches,
  filterContainers,
  projectsFrom,
  cpuText,
  shortImageId,
} from './dockerFormat.js'

test('formatUptimeZh 中文时长', () => {
  assert.equal(formatUptimeZh(30), '30秒')
  assert.equal(formatUptimeZh(180), '3分')
  assert.equal(formatUptimeZh(41 * 3600), '41时')
  assert.equal(formatUptimeZh(5 * 86400), '5天')
  assert.equal(formatUptimeZh(7 * 7 * 86400), '7周')
  assert.equal(formatUptimeZh(-5), '0秒')
  assert.equal(formatUptimeZh(0), '0秒')
})

test('stateLabel 映射', () => {
  assert.equal(stateLabel('running'), '运行中')
  assert.equal(stateLabel('exited'), '已停止')
  assert.equal(stateLabel('paused'), '已暂停')
  assert.equal(stateLabel('weird'), 'weird')
})

test('portText 端口', () => {
  assert.equal(portText([]), '')
  assert.equal(
    portText([{ hostIp: '0.0.0.0', hostPort: 27017, containerPort: 27017 }]),
    '27017→27017',
  )
  assert.equal(
    portText([{ hostIp: '::', hostPort: 27017, containerPort: 27017 }]),
    '27017→27017',
  )
  assert.equal(
    portText([{ hostIp: '127.0.0.1', hostPort: 8080, containerPort: 80 }]),
    '127.0.0.1:8080→80',
  )
  assert.equal(
    portText([
      { hostIp: '0.0.0.0', hostPort: 80, containerPort: 80 },
      { hostIp: '0.0.0.0', hostPort: 443, containerPort: 443 },
    ]),
    '80→80, 443→443',
  )
})

test('searchMatches 范围', () => {
  const c = {
    name: 'n8n',
    id: '3e6ef24e3a12',
    image: 'n8n:2.30.6',
    ports: [{ hostIp: '0.0.0.0', hostPort: 27017, containerPort: 27017 }],
  }
  assert.equal(searchMatches(c, 'n8n'), true)
  assert.equal(searchMatches(c, '2.30'), true)
  assert.equal(searchMatches(c, '27017'), true)
  assert.equal(searchMatches(c, 'projectX'), false)
})

test('filterContainers 组合筛选', () => {
  const list = [
    { name: 'a', state: 'running', project: 'docker', ports: [] },
    { name: 'b', state: 'exited', project: 'docker', ports: [] },
    { name: 'c', state: 'running', project: '', ports: [] },
  ]
  assert.equal(filterContainers(list).length, 3)
  assert.equal(filterContainers(list, { state: 'running' }).length, 2)
  assert.equal(filterContainers(list, { project: 'docker' }).length, 2)
  assert.equal(filterContainers(list, { state: 'running', project: 'docker' }).length, 1)
  assert.equal(filterContainers(list, { query: 'a' }).length, 1)
})

test('projectsFrom 去重', () => {
  const list = [
    { project: 'docker' },
    { project: 'docker' },
    { project: 'root' },
    { project: '' },
  ]
  assert.deepEqual(projectsFrom(list), ['docker', 'root'])
})

test('cpuText', () => {
  assert.equal(cpuText(0.08), '0.08%')
  assert.equal(cpuText(-1), '')
  assert.equal(cpuText(undefined), '')
})

test('shortImageId', () => {
  assert.equal(shortImageId('sha256:abcdef1234567890'), 'abcdef123456')
  assert.equal(shortImageId('abcdef123456'), 'abcdef123456')
})

import {
  healthLabel,
  sortContainers,
  isSensitiveEnvKey,
  parseEnvEntry,
  filterLogLines,
} from './dockerFormat.js'

test('healthLabel maps known states', () => {
  assert.equal(healthLabel('healthy'), '健康')
  assert.equal(healthLabel('unhealthy'), '异常')
  assert.equal(healthLabel('starting'), '启动中')
  assert.equal(healthLabel(''), '')
})

test('sortContainers sorts by cpu, mem, uptime, and name', () => {
  const list = [
    { name: 'b', cpuPercent: 1.5, memBytes: 200, uptimeSec: 10 },
    { name: 'a', cpuPercent: 5.0, memBytes: 100, uptimeSec: 50 },
    { name: 'c', cpuPercent: 0.2, memBytes: 300, uptimeSec: 30 },
  ]
  assert.deepEqual(sortContainers(list, 'cpu', 'desc').map((x) => x.name), ['a', 'b', 'c'])
  assert.deepEqual(sortContainers(list, 'mem', 'desc').map((x) => x.name), ['c', 'b', 'a'])
  assert.deepEqual(sortContainers(list, 'uptime', 'asc').map((x) => x.name), ['b', 'c', 'a'])
  assert.deepEqual(sortContainers(list, 'name', 'asc').map((x) => x.name), ['a', 'b', 'c'])
})

test('parseEnvEntry detects sensitive keys', () => {
  const normal = parseEnvEntry('SPRING_PROFILES_ACTIVE=prod')
  assert.equal(normal.key, 'SPRING_PROFILES_ACTIVE')
  assert.equal(normal.value, 'prod')
  assert.equal(normal.sensitive, false)

  const secret = parseEnvEntry('DB_PASSWORD=my=secret=val')
  assert.equal(secret.key, 'DB_PASSWORD')
  assert.equal(secret.value, 'my=secret=val')
  assert.equal(secret.sensitive, true)
  assert.equal(isSensitiveEnvKey('REDIS_TOKEN'), true)
})

test('filterLogLines filters by level and query', () => {
  const lines = [
    '2026-12-29 INFO server started',
    '2026-12-29 WARN slow query detected',
    '2026-12-29 ERROR connection refused',
  ]
  assert.equal(filterLogLines(lines, { level: 'error' }).length, 1)
  assert.equal(filterLogLines(lines, { level: 'warn' }).length, 2)
  assert.equal(filterLogLines(lines, { query: 'query' }).length, 1)
  assert.equal(filterLogLines(lines, { level: 'error', query: 'query' }).length, 0)
})
