// Minimal ambient declarations so `tsc` can type-check this worker without @types/node.
// The Orca typings' tsconfig restricts typeRoots to .orca/types, which ship no Node types.

declare const process: {
  env: Record<string, string | undefined>
  platform: string
  execPath: string
  cwd(): string
}

declare module 'node:fs' {
  export type Stats = { size: number; mtimeMs: number; isDirectory(): boolean }
  export function existsSync(path: string): boolean
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void
  export function mkdtempSync(prefix: string): string
  export function readdirSync(path: string): string[]
  export function readFileSync(path: string, encoding: 'utf8'): string
  export function statSync(path: string): Stats
  export function rmSync(
    path: string,
    options?: { recursive?: boolean; force?: boolean; maxRetries?: number; retryDelay?: number }
  ): void
  export function writeFileSync(path: string, data: string, encoding?: 'utf8'): void
}

declare module 'node:os' {
  export function homedir(): string
  export function tmpdir(): string
}

declare module 'node:path' {
  export function dirname(path: string): string
  export function join(...parts: string[]): string
}

declare module 'node:crypto' {
  export type Hash = {
    update(data: string, encoding?: 'utf8'): Hash
    digest(encoding: 'hex'): string
  }
  export function createHash(algorithm: string): Hash
}

declare module 'node:child_process' {
  export type ExecFileError = Error & {
    code?: number | string | null
    killed?: boolean
    signal?: string | null
  }
  export type ExecFileOptions = {
    timeout?: number
    maxBuffer?: number
    windowsHide?: boolean
    encoding?: 'utf8'
    env?: Record<string, string | undefined>
  }
  export function execFile(
    file: string,
    args: readonly string[],
    options: ExecFileOptions,
    callback: (error: ExecFileError | null, stdout: string, stderr: string) => void
  ): unknown
}
