#!/usr/bin/env node
'use strict'

const { existsSync, readdirSync } = require('node:fs')
const { spawnSync } = require('node:child_process')
const { extname, join } = require('node:path')

const root = join(__dirname, '..')

function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { cwd: root, stdio: 'inherit', env: process.env })
  if (result.error) {
    console.error('无法执行 ' + command + '：' + result.error.message)
    return 1
  }
  return result.status === null ? 1 : result.status
}

function runGitDiffCheck({ spawn = spawnSync, cwd = root, env = process.env, warn = console.warn, error = console.error } = {}) {
  const result = spawn('git', ['diff', '--check'], { cwd, stdio: 'inherit', env })
  if (result.error) {
    if (result.error.code === 'ENOENT') {
      warn('⚠ 未检测到 git，已跳过 git diff --check（前序语法与测试已全部通过）')
      return 0
    }
    error('无法执行 git：' + result.error.message)
    return 1
  }
  return result.status === null ? 1 : result.status
}

function collectSources(directory) {
  const absolute = join(root, directory)
  if (!existsSync(absolute)) return []
  const files = []
  for (const entry of readdirSync(absolute, { withFileTypes: true })) {
    const relative = join(directory, entry.name)
    if (entry.isDirectory()) files.push(...collectSources(relative))
    else if (['.js', '.cjs', '.mjs'].includes(extname(entry.name))) files.push(relative)
  }
  return files.sort()
}

function main(args = process.argv.slice(2)) {
  const allowed = new Set(['--coverage', '--syntax-only'])
  const unknown = args.filter((arg) => !allowed.has(arg))
  if (unknown.length > 0) {
    console.error('未知参数：' + unknown.join('、') + '\n用法：node scripts/verify.cjs [--coverage] [--syntax-only]')
    process.exit(2)
  }
  if (args.includes('--coverage') && args.includes('--syntax-only')) {
    console.error('--coverage 与 --syntax-only 不能同时使用')
    process.exit(2)
  }

  // Kimi Desktop exposes an Electron-backed Node shim. Re-execute with the
  // project-local standalone runtime so probe.test.js can create real app.asar dirs.
  if (process.versions.electron) {
    const portableNode = join(root, '.tools', 'node', 'node.exe')
    if (!existsSync(portableNode)) {
      console.error('当前 Node 带有 Electron ASAR 钩子，且未找到 .tools/node/node.exe。请使用独立 Node >= 24.9。')
      process.exit(1)
    }
    process.exit(run(portableNode, [__filename, ...args]))
  }

  const syntaxFiles = ['client.js', ...collectSources('lib'), ...collectSources('scripts'), ...collectSources('test')]
  for (const file of syntaxFiles) {
    const status = run(process.execPath, ['--check', file])
    if (status !== 0) process.exit(status)
  }
  console.log('✔ 语法检查：' + syntaxFiles.length + ' 个文件')

  if (!args.includes('--syntax-only')) {
    const testFiles = collectSources('test').filter((file) => file.endsWith('.test.js'))
    const testArgs = ['--test']
    if (args.includes('--coverage')) testArgs.push('--experimental-test-coverage')
    testArgs.push(...testFiles)
    const status = run(process.execPath, testArgs)
    if (status !== 0) process.exit(status)
  }

  const diffStatus = runGitDiffCheck()
  if (diffStatus !== 0) process.exit(diffStatus)
  console.log(args.includes('--syntax-only') ? '✔ 快速检查完成' : '✔ 完整检查完成（不代表真实 DSH 宿主验收）')
}

if (require.main === module) main()

module.exports = { runGitDiffCheck }
