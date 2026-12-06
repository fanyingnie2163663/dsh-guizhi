import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { runGitDiffCheck } = require('../scripts/verify.cjs')
const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')

test('runGitDiffCheck：git 缺失（ENOENT）时打印中文警告并返回 0', () => {
  const warnings = []
  const errors = []
  const status = runGitDiffCheck({
    spawn() {
      const error = new Error('spawnSync git ENOENT')
      error.code = 'ENOENT'
      return { error, status: null }
    },
    warn(message) {
      warnings.push(message)
    },
    error(message) {
      errors.push(message)
    },
  })
  assert.equal(status, 0)
  assert.deepEqual(errors, [])
  assert.deepEqual(warnings, ['⚠ 未检测到 git，已跳过 git diff --check（前序语法与测试已全部通过）'])
})

test('runGitDiffCheck：非 ENOENT spawn 失败或 git diff --check 返回非零时保持非零退出码', () => {
  const warnings = []
  const errors = []
  const spawnFailStatus = runGitDiffCheck({
    spawn() {
      const error = new Error('spawnSync git EACCES')
      error.code = 'EACCES'
      return { error, status: null }
    },
    warn(message) {
      warnings.push(message)
    },
    error(message) {
      errors.push(message)
    },
  })
  assert.equal(spawnFailStatus, 1)
  assert.deepEqual(warnings, [])
  assert.match(errors[0], /无法执行 git：.*EACCES/)

  assert.equal(runGitDiffCheck({ spawn: () => ({ status: 2 }) }), 2)
  assert.equal(runGitDiffCheck({ spawn: () => ({ status: null }) }), 1)
  assert.equal(runGitDiffCheck({ spawn: () => ({ status: 0 }) }), 0)
})

test('verify.cjs --syntax-only：无 git 环境下警告并退出 0', () => {
  const env = { ...process.env, PATH: '', Path: '' }
  const result = spawnSync(process.execPath, ['scripts/verify.cjs', '--syntax-only'], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, 'stderr=' + String(result.stderr) + '\nstdout=' + String(result.stdout))
  assert.match(result.stdout, /✔ 语法检查：\d+ 个文件/)
  assert.match(result.stderr, /⚠ 未检测到 git，已跳过 git diff --check（前序语法与测试已全部通过）/)
  assert.match(result.stdout, /✔ 快速检查完成/)
})
