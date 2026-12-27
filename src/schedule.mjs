// The daily run without the panel: one entry in the system's own scheduler
// (Task Scheduler on Windows, launchd on macOS, cron on Linux) that starts
// `apply-pilot daily`. It is added and removed only when the user asks.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAuto, saveAuto } from './auto.mjs';

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'apply-pilot.mjs');
// Two data folders may each have their own run.
const idOf = (home) => createHash('sha256').update(process.platform === 'win32' ? resolve(home).toLowerCase() : resolve(home)).digest('hex').slice(0, 8);

export function parseTime(value) {
  const m = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error('write the time as HH:MM');
  return { hour: Number(m[1]), minute: Number(m[2]), text: `${m[1].padStart(2, '0')}:${m[2]}` };
}

const vbs = (s) => `"${String(s).replace(/"/g, '""')}"`;
const sh = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
const xml = (s) => String(s).replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);

/** What is written and run for one system; nothing is touched here. */
export function schedulePlan({ home, time, platform = process.platform, node = process.execPath, cli = CLI, electron = Boolean(process.versions.electron), user = homedir() }) {
  const at = parseTime(time), dir = resolve(home), id = idOf(dir);
  const env = { APPLY_PILOT_HOME: dir, ...(electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}) };
  const log = join(dir, 'daily.log');
  if (platform === 'win32') {
    const file = join(dir, 'apply-pilot-daily.vbs'), name = `Apply-Pilot daily ${id}`;
    return {
      name, file,
      // UTF-16 with its mark is the only Unicode that Windows Script Host reads.
      content: Buffer.from(`\ufeffSet sh = CreateObject("WScript.Shell")\r\n${Object.entries(env).map(([k, v]) => `sh.Environment("Process")(${vbs(k)}) = ${vbs(v)}\r\n`).join('')}WScript.Quit sh.Run(${vbs(`"${node}" "${cli}" daily --log`)}, 0, True)\r\n`, 'utf16le'),
      add: ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', [
        "$ErrorActionPreference='Stop'",
        "$a = New-ScheduledTaskAction -Execute \"$env:WINDIR\\System32\\wscript.exe\" -Argument ('\"' + $env:AP_FILE + '\"')",
        '$t = New-ScheduledTaskTrigger -Daily -At $env:AP_TIME',
        // Started late when the computer was off or asleep at the time.
        '$s = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 3)',
        'Register-ScheduledTask -TaskName $env:AP_NAME -Action $a -Trigger $t -Settings $s -Force | Out-Null',
      ].join('; ')], { AP_FILE: file, AP_TIME: at.text, AP_NAME: name }],
      remove: ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Unregister-ScheduledTask -TaskName $env:AP_NAME -Confirm:$false -ErrorAction Stop'], { AP_NAME: name }],
      check: ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-ScheduledTask -TaskName $env:AP_NAME -ErrorAction Stop | Out-Null'], { AP_NAME: name }],
    };
  }
  if (platform === 'darwin') {
    const name = `io.github.yingqiu0871.applypilot.${id}`, file = join(user, 'Library', 'LaunchAgents', `${name}.plist`);
    const content = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n<key>Label</key><string>${name}</string>\n<key>ProgramArguments</key><array>${[node, cli, 'daily', '--log'].map((a) => `<string>${xml(a)}</string>`).join('')}</array>\n<key>EnvironmentVariables</key><dict>${Object.entries({ ...env, PATH: process.env.PATH || '' }).map(([k, v]) => `<key>${k}</key><string>${xml(v)}</string>`).join('')}</dict>\n<key>StartCalendarInterval</key><dict><key>Hour</key><integer>${at.hour}</integer><key>Minute</key><integer>${at.minute}</integer></dict>\n</dict></plist>\n`;
    return { name, file, content, before: ['launchctl', ['unload', file], {}], add: ['launchctl', ['load', file], {}], remove: ['launchctl', ['unload', file], {}], check: ['launchctl', ['list', name], {}] };
  }
  const mark = `# apply-pilot ${id}`;
  // cron gives a short PATH, and % has its own meaning there.
  const line = `${at.minute} ${at.hour} * * * ${Object.entries({ ...env, PATH: process.env.PATH || '' }).map(([k, v]) => `${k}=${sh(v)}`).join(' ')} ${sh(node)} ${sh(cli)} daily --log ${mark}`.replace(/%/g, '\\%');
  return { name: mark, cron: { mark, line }, log };
}

const run = ([file, args, env], input) => execFileSync(file, args, { env: { ...process.env, ...env }, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, timeout: 60000 });
const crontab = () => { try { return run(['crontab', ['-l'], {}]); } catch { return ''; } };
const withoutMark = (text, mark) => text.split('\n').filter((l) => !l.endsWith(mark)).join('\n').replace(/\n+$/, '');

export function addSchedule(home, time, { platform = process.platform, exec = run, plan = schedulePlan({ home, time, platform }) } = {}) {
  if (plan.cron) exec(['crontab', ['-'], {}], `${[withoutMark(crontab(), plan.cron.mark), plan.cron.line].filter(Boolean).join('\n')}\n`);
  else {
    if (plan.before && existsSync(plan.file)) { try { exec(plan.before); } catch { /* was not loaded */ } }
    mkdirSync(dirname(plan.file), { recursive: true });
    writeFileSync(plan.file, plan.content);
    exec(plan.add);
  }
  return saveAuto(home, 'schedule', { time: parseTime(time).text });
}

export function removeSchedule(home, { platform = process.platform, exec = run, plan = schedulePlan({ home, time: '0:00', platform }) } = {}) {
  let there = true;
  if (!plan.cron) { try { exec(plan.check); } catch { there = false; } } // removed by hand before
  if (plan.cron) exec(['crontab', ['-'], {}], `${withoutMark(crontab(), plan.cron.mark)}\n`);
  else if (there) exec(plan.remove);
  if (plan.file) rmSync(plan.file, { force: true });
  saveAuto(home, 'schedule', null);
}

export const scheduleState = (home) => ({ time: readAuto(home).schedule?.time || '' });
