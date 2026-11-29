const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '../docs')
const args = process.argv.slice(2)
let host = '127.0.0.1'
let port = 7100

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index]
  if (arg === '--host') {
    const value = args[index + 1]
    if (value && !value.startsWith('--')) {
      host = value
      index += 1
    } else {
      host = '0.0.0.0'
    }
  } else if (arg.startsWith('--host=')) {
    host = arg.slice('--host='.length) || '0.0.0.0'
  } else if (arg === '--port' && args[index + 1]) {
    port = Number(args[index + 1])
    index += 1
  } else if (arg.startsWith('--port=')) {
    port = Number(arg.slice('--port='.length))
  }
}

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('Invalid port. Use --port 7100 or another free TCP port.')
  process.exit(1)
}

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
}

const server = http.createServer((request, response) => {
  let pathname = '/'
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
  } catch {
    response.writeHead(400).end('Bad request')
    return
  }
  if (pathname === '/' || pathname === '/index.html') pathname = '/ui-preview.html'
  const filePath = path.resolve(root, `.${pathname}`)
  if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
    response.writeHead(403).end('Forbidden')
    return
  }
  fs.stat(filePath, (statError, stat) => {
    if (statError || !stat.isFile()) {
      response.writeHead(404).end('Not found')
      return
    }
    response.writeHead(200, {
      'content-type': contentTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store',
    })
    if (request.method === 'HEAD') {
      response.end()
      return
    }
    fs.createReadStream(filePath).pipe(response)
  })
})

server.listen(port, host, () => {
  console.log(`Guizhi UI preview: http://${host}:${port}/`)
})
