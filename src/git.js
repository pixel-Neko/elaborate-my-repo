import { execFile } from 'node:child_process';

// The repository being analysed is not trusted: its own git config must not be able to start programs.
const SAFE = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'log.showSignature=false', '-c', 'core.quotePath=false'];

export function git(cwd, args) {
  return new Promise((resolve, reject) => {
    execFile('git', [...SAFE, ...args], { cwd, maxBuffer: 1 << 30, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } },
      (error, stdout) => (error ? reject(error) : resolve(stdout)));
  });
}
