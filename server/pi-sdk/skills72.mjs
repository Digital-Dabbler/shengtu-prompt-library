// Pi 1.12.0：@earendil-works/pi-coding-agent/docs/skills.md。SDK 默认目录扫描会跟随链接，
// 只传显式筛过的 SKILL.md。资料和技能使用同一份虚拟路径清单，不拿模型输入拼本机路径。
import { isUtf8 } from 'node:buffer';
import { lstatSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, posix, resolve } from 'node:path';
import { loadSkills } from '@earendil-works/pi-coding-agent';

function catalog(cwd, agentDir, skillsDir) {
  const files = new Map();
  const skillPaths = [];
  function scan(dir, base) {
    if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const { name } = entry;
      if (/^\.|^(node_modules|scripts)$|[\\:\x00-\x1f]|[. ]$/i.test(name)) continue;
      const path = join(dir, name);
      const id = `${base}/${name}`;
      if (entry.isDirectory()) scan(path, id);
      else if (entry.isFile() && base !== 'skills' && /\.(md|txt|json|csv)$/i.test(name)) {
        if (lstatSync(path, { throwIfNoEntry: false })?.nlink !== 1) continue;
        files.set(id, path);
        if (name === 'SKILL.md') skillPaths.push(path);
      }
    }
  }
  if (skillsDir) scan(resolve(skillsDir), 'skills');
  const result = loadSkills({ cwd, agentDir, skillPaths, includeDefaults: false });
  const ids = new Map([...files].map(([id, path]) => [path, id]));
  for (const skill of result.skills) {
    skill.filePath = ids.get(skill.filePath);
    skill.baseDir = posix.dirname(skill.filePath);
    skill.sourceInfo.path = skill.filePath;
    skill.sourceInfo.baseDir = skill.baseDir;
  }
  for (const diagnostic of result.diagnostics) {
    diagnostic.path = ids.get(diagnostic.path);
    if (diagnostic.collision) {
      const c = diagnostic.collision;
      c.winnerPath = ids.get(c.winnerPath);
      c.loserPath = ids.get(c.loserPath);
    }
  }
  return { result, files };
}

export function discover(cwd, agentDir, skillsDir) {
  return catalog(cwd, agentDir, skillsDir).result;
}

export async function readSkill(path, skillsDir) {
  try {
    const root = dirname(skillsDir);
    const { result, files } = catalog(root, root, skillsDir);
    const file = files.get(path);
    if (file) {
      let base = posix.dirname(path);
      while (base !== 'skills' && !files.has(`${base}/SKILL.md`)) base = posix.dirname(base);
      if (result.skills.some(skill => skill.baseDir === base && !skill.disableModelInvocation)) {
        const data = await readFile(file);
        if (isUtf8(data) && !data.includes(0)) return data.toString('utf8');
      }
    }
  } catch { /* 不把本机路径或系统错误回传给模型。 */ }
  throw Error('技能文件不可用');
}
