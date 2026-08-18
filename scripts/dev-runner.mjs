import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, '..')
const pythonEngineDir = path.join(projectRoot, 'python-engine')

const isWin = process.platform === 'win32'
const npmCmd = isWin ? 'npm.cmd' : 'npm'
const pythonCmd = isWin ? 'python' : 'python3'

console.log('🚀 Launching MLFlow Studio Dev Orchestrator (Vite + Python Engine)...')

// 1. Spawn Vite dev server
const viteProcess = spawn(npmCmd, ['run', 'dev'], {
  cwd: projectRoot,
  stdio: 'pipe',
  shell: true,
})

viteProcess.stdout?.on('data', (data) => {
  process.stdout.write(`[Vite] ${data.toString()}`)
})

viteProcess.stderr?.on('data', (data) => {
  process.stderr.write(`[Vite ERR] ${data.toString()}`)
})

// 2. Spawn Python Engine
const pythonProcess = spawn(pythonCmd, ['main.py'], {
  cwd: pythonEngineDir,
  stdio: 'pipe',
  shell: true,
})

pythonProcess.stdout?.on('data', (data) => {
  process.stdout.write(`[Python Engine] ${data.toString()}`)
})

pythonProcess.stderr?.on('data', (data) => {
  process.stderr.write(`[Python Engine ERR] ${data.toString()}`)
})

function cleanup() {
  console.log('\n Shutting down Vite & Python Engine processes cleanly...')
  try {
    if (viteProcess && viteProcess.pid) {
      if (isWin) {
        spawn('taskkill', ['/pid', viteProcess.pid.toString(), '/f', '/t'])
      } else {
        viteProcess.kill('SIGTERM')
      }
    }
  } catch {
    // Ignore cleanup error
  }

  try {
    if (pythonProcess && pythonProcess.pid) {
      if (isWin) {
        spawn('taskkill', ['/pid', pythonProcess.pid.toString(), '/f', '/t'])
      } else {
        pythonProcess.kill('SIGTERM')
      }
    }
  } catch {
    // Ignore cleanup error
  }

  // Double check release port 47821 on Windows
  if (isWin) {
    try {
      spawn('powershell', ['-Command', 'Get-NetTCPConnection -LocalPort 47821 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }'], { shell: true })
    } catch {
      // Ignore
    }
  }
}

process.on('SIGINT', () => {
  cleanup()
  process.exit(0)
})

process.on('SIGTERM', () => {
  cleanup()
  process.exit(0)
})
