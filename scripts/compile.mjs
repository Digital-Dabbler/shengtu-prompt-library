// 编译：把 data\ 四层真源 → runtime\library.json（插件只读的那一份）
//
// 规则（见 AGENTS.md / docs\实施计划.md 第七节）：
//   - 只有本脚本能写 runtime\library.json
//   - 任何门禁不通过 → 报错退出，旧 library.json 原封不动
//   - 写入用「临时文件 + 改名」的原子写法，不会出现写了一半的文件
//
// 用法：node scripts\compile.mjs
// 也可被 server.mjs 和测试 import 复用。

import { readFile, writeFile, rename, unlink, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  APP_ROOT,
  dataDir,
  runtimeDir,
  libraryRuntimeFile,
  dataFile,
  sharedAxesFile,
  libraryAxesFile,
  sharedCategoriesFile,
  setLibraryRoot,
} from './library-paths.mjs';

// ---------- 路径 ----------
//
// 多资源库之后，这些路径要跟着「当前库」走，不能写死。所以它们是 let 出来的
// 活绑定（ES 模块的导出是活的，import 方随时看到最新值），切库时由
// syncPaths() 一起改。谁也别在模块顶层把它们抄进数组/对象里——那样会冻住。

export const ROOT = APP_ROOT;
export let DATA_DIR = dataDir();
export let RUNTIME_DIR = runtimeDir();
export let RUNTIME_FILE = libraryRuntimeFile();

export let CAPTURES_FILE = dataFile('captures.jsonl');
export let TERMS_FILE = dataFile('terms.json');
export let RECIPES_FILE = dataFile('recipes.json');
export let PROMPTS_FILE = dataFile('prompts.json');
export let STYLES_FILE = dataFile('styles.json');
//
// 这里**没有** AXES_FILE。判定轴是共享规则，留在程序目录 data\axes.json，
// 不跟库走；要读轴一律用 readAxes()（公共轴 + 库自己那份合并）。
// 以前有个 `AXES_FILE = dataFile('axes.json')`，名字像「轴文件」却指向
// 当前库的 data 目录——那里根本没有这个文件，读回来是 0 个轴，
// 贴什么标签都被拒。2026-12-10 删掉了，别再加回来。

/**
 * 把上面这堆路径重新指向「当前库」。
 * 切库后必须调用一次，否则读写还会落在旧库上。
 */
export function syncPaths() {
  DATA_DIR = dataDir();
  RUNTIME_DIR = runtimeDir();
  RUNTIME_FILE = libraryRuntimeFile();
  CAPTURES_FILE = dataFile('captures.jsonl');
  TERMS_FILE = dataFile('terms.json');
  RECIPES_FILE = dataFile('recipes.json');
  PROMPTS_FILE = dataFile('prompts.json');
  STYLES_FILE = dataFile('styles.json');
  return {
    DATA_DIR, RUNTIME_DIR, RUNTIME_FILE,
    CAPTURES_FILE, TERMS_FILE, RECIPES_FILE, PROMPTS_FILE, STYLES_FILE,
  };
}

/** 当前 data\ 下的文件（按文件名）——给需要动态拼路径的地方用 */
export function dataFileIn(fileName) {
  return dataFile(fileName);
}

/** 当前 runtime\ 下的子路径 */
export function runtimePathIn(...parts) {
  return path.join(runtimeDir(), ...parts);
}

// ---------- 门禁常量 ----------

export const GATE_VERSION = 1;
export const MAX_DISPLAY_NAME = 24;
// 画面关系一句话说清，不是写作文
export const MAX_SCENE_RELATION = 200;
/** 组合里临时手写的那一句，一句话的长度 */
export const MAX_FREE_TEXT = 400;

// ---------- 分类清单 ----------
//
// 分类从写死的 12 个改成读 data\categories.json（程序目录，所有库共用）。
// 为什么：12 类装不下 UI 类图片，要能加分类而不改代码。
//
// 注意 BROWSE_CATEGORIES 是「导出的可变数组」：别的模块 import 到的是同一个
// 数组对象，这里原地改写内容，它们立刻看到新值，不用每处都改成函数调用。

const FALLBACK_CATEGORIES = [
  '光线', '镜头', '构图', '动作', '情绪', '场景',
  '人物外观', '服装', '道具', '色彩', '材质', '成像',
];

export const BROWSE_CATEGORIES = FALLBACK_CATEGORIES.slice();

/** 分类详情：名字 → { tier, random }。题材筛选和随机抽词都靠它 */
export const CATEGORY_INFO = new Map();

let categoriesLoaded = false;

/**
 * 读分类清单。文件缺失或格式不对就退回内置的 12 类——
 * 分类是白名单，读不出来不能白屏，宁可少几类也要能用。
 */
export async function loadCategories() {
  const file = sharedCategoriesFile();
  let list = null;
  if (existsSync(file)) {
    try {
      const text = String(await readFile(file, 'utf8')).replace(/^\uFEFF/, '');
      const doc = JSON.parse(text);
      if (Array.isArray(doc?.categories)) {
        list = doc.categories
          .filter((c) => c && typeof c.name === 'string' && c.name.trim() !== '')
          .map((c) => ({
            name: c.name.trim(),
            tier: c.tier === '界面' ? '界面' : '画面',
            random: c.random !== false,
          }));
      }
    } catch {
      list = null; // 坏文件当没有，下面用内置的
    }
  }

  if (!list || list.length === 0) {
    list = FALLBACK_CATEGORIES.map((name) => ({ name, tier: '画面', random: true }));
  }

  BROWSE_CATEGORIES.length = 0;
  CATEGORY_INFO.clear();
  for (const c of list) {
    if (BROWSE_CATEGORIES.includes(c.name)) continue; // 重名只认第一个
    BROWSE_CATEGORIES.push(c.name);
    CATEGORY_INFO.set(c.name, { tier: c.tier, random: c.random });
  }
  categoriesLoaded = true;
  return BROWSE_CATEGORIES;
}

/** 某个分类参不参与随机（没登记过的按参与处理） */
export function categoryRandom(name) {
  const info = CATEGORY_INFO.get(name);
  return info ? info.random : true;
}

/** 某个分类属于哪个题材（画面/界面） */
export function categoryTier(name) {
  const info = CATEGORY_INFO.get(name);
  return info ? info.tier : '画面';
}

export const TERM_STATUSES = ['approved', 'machine-only', 'needs_review'];
export const CAPTURE_STATES = ['pending', 'processed', 'needs_review'];

// 风格卡的五个维。顺序是死的：D4 媒介权重最高，必须排在提示词最前面。
export const STYLE_AXES = ['d4', 'd1', 'd2', 'd3', 'd5'];
// 每维一句。原卡一句常常几百字符（带限定和否定），这里只拦明显异常的
export const MAX_STYLE_AXIS = 1200;
export const MAX_STYLE_NOTE = 120;

// ---------- 读真源 ----------

async function readJson(file, label) {
  if (!existsSync(file)) {
    throw new Error(`${label} 不存在：${file}`);
  }
  // Windows 记事本 / PowerShell 存盘会带 UTF-8 BOM，JSON.parse 见到 \uFEFF 直接报错。
  const text = String(await readFile(file, 'utf8')).replace(/^\uFEFF/, '');
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`${label} 不是合法 JSON（${file}）：${err.message}`);
  }
}

/**
 * 读取全部真源。任何文件坏掉都抛错，不做"尽力而为"。
 */
export async function readTruth() {
  const [termsDoc, recipesDoc, promptsDoc, stylesDoc] = await Promise.all([
    readJson(TERMS_FILE, '原子词文件 terms.json'),
    readJson(RECIPES_FILE, '配方文件 recipes.json'),
    readJson(PROMPTS_FILE, '完整 Prompt 文件 prompts.json'),
    readJson(STYLES_FILE, '风格卡文件 styles.json'),
  ]);

  const axesDoc = await readAxes();
  const captures = await readCaptures();

  return {
    terms: Array.isArray(termsDoc.terms) ? termsDoc.terms : [],
    recipes: Array.isArray(recipesDoc.recipes) ? recipesDoc.recipes : [],
    prompts: Array.isArray(promptsDoc.prompts) ? promptsDoc.prompts : [],
    styles: Array.isArray(stylesDoc.styles) ? stylesDoc.styles : [],
    axes: axesDoc ?? {},
    captures,
  };
}

/**
 * 读判定轴：公共的那份 + 当前库自己的那份，合并。
 *
 * 为什么分开：判定轴是规则不是内容。怎么给词打标签，跟这个库收的是什么图无关，
 * 所以公共那部分放程序目录，所有库自动继承（否则每建一个新库都要重配一遍）。
 * 但某个库想加自己专用的轴，就在它自己的 data\axes.json 里写，合并后生效。
 *
 * 合并规则：按 key 去重。同名时**库里的优先**（允许库覆盖公共定义）。
 * 两边的 conflicts 拼接，库里的冲突规则排在后面。
 */
export async function readAxes() {
  const sharedFile = sharedAxesFile();
  const ownFile = libraryAxesFile();
  const same = path.resolve(sharedFile).toLowerCase() === path.resolve(ownFile).toLowerCase();

  // 公共轴是硬依赖：没有它，所有标签都无从校验，必须明确报错，不能静默当成空。
  // （2026-12-02 踩过：库自己那份 axes.json 被删后，旧代码仍按「必须有」去读，
  //   结果整个服务 503；反过来如果静默容错，改错了也发现不了。）
  if (!existsSync(sharedFile)) {
    throw new Error(`公共判定轴文件不存在：${sharedFile}（这份是所有库共用的，不能删）`);
  }
  const shared = await readJson(sharedFile, '公共判定轴文件 axes.json');

  // 库自己那份是可选的：没有就用公共的，不算错
  const own = same ? null : await readJsonOptional(ownFile, null);

  const sharedAxes = Array.isArray(shared?.axes) ? shared.axes : [];
  const ownAxes = (!same && own && Array.isArray(own.axes)) ? own.axes : [];

  const merged = new Map();
  for (const a of sharedAxes) if (a?.key) merged.set(a.key, a);
  // 库自己的覆盖同名的公共轴
  for (const a of ownAxes) if (a?.key) merged.set(a.key, a);

  const conflicts = [
    ...(Array.isArray(shared?.conflicts) ? shared.conflicts : []),
    ...(!same && Array.isArray(own?.conflicts) ? own.conflicts : []),
  ];

  return {
    schemaVersion: Math.max(Number(shared?.schemaVersion) || 2, Number(own?.schemaVersion) || 2),
    note: own?.note || shared?.note || '',
    axes: [...merged.values()],
    conflicts,
    conflictNote: own?.conflictNote || shared?.conflictNote || '',
    // 给调试用：这两个文件合起来的（库自己那份不存在时只有公共那份）
    _sources: same ? [sharedFile] : [sharedFile, ownFile],
  };
}

/** 读 JSON，文件不存在就返回 fallback（不报错） */
async function readJsonOptional(file, fallback) {
  if (!existsSync(file)) return fallback;
  try {
    const text = String(await readFile(file, 'utf8')).replace(/^\uFEFF/, '');
    if (text.trim() === '') return fallback;
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

/**
 * 逐行读取 captures.jsonl。坏行要指出第几行，方便人修。
 */
export async function readCaptures() {
  if (!existsSync(CAPTURES_FILE)) return [];
  const text = await readFile(CAPTURES_FILE, 'utf8');
  const lines = text.split(/\r?\n/);
  const out = [];
  lines.forEach((line, i) => {
    const t = line.trim();
    if (t === '') return;
    try {
      out.push(JSON.parse(t));
    } catch (err) {
      throw new Error(`captures.jsonl 第 ${i + 1} 行不是合法 JSON：${err.message}`);
    }
  });
  return out;
}

// ---------- 校验 ----------

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim() !== '';
}

/** 轴 → 允许的取值。没有 axes.json 时返回 null，标签只查格式不查轴值。 */
function axisIndex(truth) {
  const list = truth?.axes?.axes;
  if (!Array.isArray(list) || list.length === 0) return null;
  return new Map(list.map((a) => [a.key, Array.isArray(a.values) ? a.values : []]));
}

/**
 * 门禁校验。返回 { errors, warnings }。
 * errors 非空 → 不许生成 runtime。
 */
export function validate(truth) {
  const errors = [];
  const warnings = [];

  const termIds = new Set();
  const recipeIds = new Set();
  const styleIds = new Set();
  const styleNames = new Map();

  // --- 原子词 ---
  truth.terms.forEach((term, i) => {
    const where = `terms[${i}]${term?.id ? `（${term.id}）` : ''}`;

    for (const field of ['id', 'displayName', 'prompt', 'browseCategory', 'visualRole', 'status', 'createdAt']) {
      if (!isNonEmptyString(term?.[field])) {
        errors.push(`${where} 缺少必填字段 ${field}`);
      }
    }
    if (!isNonEmptyString(term?.id)) return;

    if (termIds.has(term.id)) {
      errors.push(`${where} id 重复：${term.id}`);
    }
    termIds.add(term.id);

    if (isNonEmptyString(term.displayName) && [...term.displayName].length > MAX_DISPLAY_NAME) {
      errors.push(`${where} 显示名超过 ${MAX_DISPLAY_NAME} 个字符：${term.displayName}`);
    }

    if (isNonEmptyString(term.browseCategory) && !BROWSE_CATEGORIES.includes(term.browseCategory)) {
      errors.push(`${where} 分类不在白名单：${term.browseCategory}`);
    }

    if (isNonEmptyString(term.status) && !TERM_STATUSES.includes(term.status)) {
      errors.push(`${where} status 非法：${term.status}`);
    }

    // 判定轴标签：形如「色彩.色相=无」。轴和取值必须都在 axes.json 里。
    // 没有 tags 字段 = 还没标注（进欠账清单）；tags 是空数组 = 看过但没轴可贴。
    if (term?.tags !== undefined && !Array.isArray(term.tags)) {
      errors.push(`${where} tags 必须是数组`);
    } else if (Array.isArray(term.tags)) {
      const axes = axisIndex(truth);
      const usedAxes = new Set();
      for (const tag of term.tags) {
        if (!isNonEmptyString(tag)) {
          errors.push(`${where} 有一个空标签`);
          continue;
        }
        const cut = tag.indexOf('=');
        if (cut <= 0 || cut === tag.length - 1) {
          errors.push(`${where} 标签格式不对，应为「轴=值」：${tag}`);
          continue;
        }
        const axisKey = tag.slice(0, cut).trim();
        const value = tag.slice(cut + 1).trim();
        if (usedAxes.has(axisKey)) {
          errors.push(`${where} 同一个轴贴了两个取值：${axisKey}`);
        }
        usedAxes.add(axisKey);
        if (axes) {
          const allowed = axes.get(axisKey);
          if (!allowed) errors.push(`${where} 标签用了不存在的轴：${axisKey}`);
          else if (!allowed.includes(value)) {
            errors.push(`${where} 轴 ${axisKey} 没有取值「${value}」，可选：${allowed.join(' / ')}`);
          }
        }
      }
    }

    // 机器只能做字符串层面的近似判断：视觉职责直接抄了分类，就判可疑
    if (isNonEmptyString(term.visualRole) && term.visualRole.trim() === String(term.browseCategory).trim()) {
      errors.push(`${where} 视觉职责和浏览分类一模一样，等于没写（${term.visualRole}）`);
    }

    // 长文本塞进原子词：超过约 40 字且含 2 个以上分隔机制，判可疑
    const name = String(term.displayName ?? '');
    if ([...name].length > MAX_DISPLAY_NAME) {
      // 已在上面的长度检查报过，这里不重复
    } else if ([...name].length > 30 && /[，,、；;]/.test(name)) {
      warnings.push(`${where} 显示名偏长且带多个分隔符，确认它不是一段描述：${name}`);
    }
  });

  // --- 配方 ---
  truth.recipes.forEach((recipe, i) => {
    const where = `recipes[${i}]${recipe?.id ? `（${recipe.id}）` : ''}`;

    for (const field of ['id', 'displayName', 'createdAt']) {
      if (!isNonEmptyString(recipe?.[field])) {
        errors.push(`${where} 缺少必填字段 ${field}`);
      }
    }

    if (!Array.isArray(recipe?.termIds) || recipe.termIds.length === 0) {
      errors.push(`${where} termIds 必须是非空数组`);
    } else {
      for (const tid of recipe.termIds) {
        if (!termIds.has(tid)) {
          errors.push(`${where} 引用了不存在的词 ${tid}（悬空引用，先修数据再编译）`);
        }
      }
    }

    // 组合顺序：选填。有它就能还原「词 + 临时句子」混在一起的原始顺序。
    if (Array.isArray(recipe?.items) && recipe.items.length > 0) {
      recipe.items.forEach((it, k) => {
        if (it?.kind === 'term') {
          if (!isNonEmptyString(it.id)) {
            errors.push(`${where} items[${k}] 缺 id`);
          } else if (!termIds.has(it.id)) {
            errors.push(`${where} items[${k}] 引用了不存在的词 ${it.id}`);
          }
        } else if (it?.kind === 'free') {
          if (!isNonEmptyString(it.text)) {
            errors.push(`${where} items[${k}] 的临时句子是空的`);
          } else if ([...it.text].length > MAX_FREE_TEXT) {
            errors.push(
              `${where} items[${k}] 临时句子超过 ${MAX_FREE_TEXT} 个字符（现在 ${[...it.text].length} 个）`,
            );
          }
        } else {
          errors.push(`${where} items[${k}] 的 kind 只能是 term 或 free`);
        }
      });
    }

    if (isNonEmptyString(recipe?.id)) {
      if (recipeIds.has(recipe.id)) errors.push(`${where} id 重复：${recipe.id}`);
      recipeIds.add(recipe.id);
    }

    // 画面关系：选填，但填了不能是长篇大论
    if (isNonEmptyString(recipe?.sceneRelation)) {
      const n = [...recipe.sceneRelation].length;
      if (n > MAX_SCENE_RELATION) {
        errors.push(`${where} 画面关系超过 ${MAX_SCENE_RELATION} 个字符（现在 ${n} 个）`);
      }
    }

    // 风格快照：选填。存的是当时那五句英文，不指向风格卡——
    // 卡改名或删掉都不会让这条配方变样。
    if (recipe?.styleSnapshot) {
      const snap = recipe.styleSnapshot;
      if (!isNonEmptyString(snap.displayName)) {
        errors.push(`${where} 风格快照缺 displayName`);
      } else if ([...snap.displayName].length > MAX_DISPLAY_NAME) {
        errors.push(`${where} 风格快照的名字超过 ${MAX_DISPLAY_NAME} 个字符`);
      }
      const values = snap.values;
      if (!values || typeof values !== 'object') {
        errors.push(`${where} 风格快照缺 values`);
      } else {
        for (const ax of STYLE_AXES) {
          const key = ax.toUpperCase();
          if (!isNonEmptyString(values[key])) {
            errors.push(`${where} 风格快照的 ${key} 是空的`);
          }
        }
      }
    }
  });

  // --- 完整 Prompt ---
  truth.prompts.forEach((p, i) => {
    const where = `prompts[${i}]${p?.id ? `（${p.id}）` : ''}`;
    for (const field of ['id', 'displayName', 'text', 'createdAt']) {
      if (!isNonEmptyString(p?.[field])) {
        errors.push(`${where} 缺少必填字段 ${field}`);
      }
    }
  });

  // --- 原始收录 ---
  truth.captures.forEach((c, i) => {
    const where = `captures[${i}]${c?.id ? `（${c.id}）` : ''}`;
    if (!isNonEmptyString(c?.id)) errors.push(`${where} 缺少 id`);
    if (!isNonEmptyString(c?.rawText)) errors.push(`${where} 缺少原文 rawText`);
    if (isNonEmptyString(c?.state) && !CAPTURE_STATES.includes(c.state)) {
      errors.push(`${where} state 非法：${c.state}`);
    }
  });

  // --- 风格卡 ---
  (truth.styles || []).forEach((style, i) => {
    const where = `styles[${i}]${style?.id ? `（${style.id}）` : ''}`;

    for (const field of ['id', 'displayName', 'createdAt', 'updatedAt']) {
      if (!isNonEmptyString(style?.[field])) {
        errors.push(`${where} 缺少必填字段 ${field}`);
      }
    }

    if (isNonEmptyString(style?.id)) {
      if (styleIds.has(style.id)) errors.push(`${where} id 重复：${style.id}`);
      styleIds.add(style.id);
    }

    if (isNonEmptyString(style?.displayName)) {
      const n = [...style.displayName].length;
      if (n > MAX_DISPLAY_NAME) {
        errors.push(`${where} 显示名超过 ${MAX_DISPLAY_NAME} 个字符（现在 ${n} 个）`);
      }
      const key = style.displayName.trim();
      if (styleNames.has(key)) {
        errors.push(`${where} 显示名和 ${styleNames.get(key)} 重复：${key}`);
      } else {
        styleNames.set(key, style.id || where);
      }
    }

    // 五个维一个都不能空——空一维，拼出来的提示词就有个洞
    for (const ax of STYLE_AXES) {
      const v = style?.[ax];
      if (!isNonEmptyString(v)) {
        errors.push(`${where} ${ax.toUpperCase()} 还没填`);
        continue;
      }
      const n = [...v].length;
      if (n > MAX_STYLE_AXIS) {
        warnings.push(`${where} ${ax.toUpperCase()} 有 ${n} 个字符，偏长，模型可能吃后半段`);
      }
    }

    // 中文备注：五个都有最好，缺了只是侧栏不好读，不拦
    const notes = style?.notes;
    if (notes && typeof notes === 'object') {
      for (const ax of STYLE_AXES) {
        const nv = notes[ax.toUpperCase()];
        if (!isNonEmptyString(nv)) {
          warnings.push(`${where} 缺 ${ax.toUpperCase()} 的中文备注，侧栏会显示英文`);
          continue;
        }
        if ([...nv].length > MAX_STYLE_NOTE) {
          warnings.push(`${where} ${ax.toUpperCase()} 中文备注偏长（${[...nv].length} 字）`);
        }
      }
    } else {
      warnings.push(`${where} 没有 notes，侧栏会显示英文原文`);
    }
  });

  return { errors, warnings };
}

// ---------- 生成运行时 ----------

export function buildLibrary(truth, now = new Date()) {
  const counts = {
    terms: truth.terms.length,
    recipes: truth.recipes.length,
    prompts: truth.prompts.length,
    styles: (truth.styles || []).length,
    captures: truth.captures.length,
    pending: truth.captures.filter((c) => c.state === 'pending').length,
    needsReview: truth.captures.filter((c) => c.state === 'needs_review').length,
  };

  return {
    schemaVersion: 1,
    gateVersion: GATE_VERSION,
    generatedAt: now.toISOString(),
    counts,
    // 判定轴定义原样带给运行时：插件和规则层都按同一份轴表判，不各写一套
    axes: truth.axes ?? {},
    // 分类清单也带给插件：以后加分类只改 data\categories.json，插件自动跟上
    categories: BROWSE_CATEGORIES.map((name) => ({
      name,
      tier: categoryTier(name),
      random: categoryRandom(name),
    })),
    // 插件只需要能搜、能复制、能改三个字段的东西，原文不进运行时
    terms: truth.terms.map((t) => ({
      id: t.id,
      displayName: t.displayName,
      prompt: t.prompt,
      browseCategory: t.browseCategory,
      visualRole: t.visualRole,
      meaning: t.meaning ?? '',
      aliases: Array.isArray(t.aliases) ? t.aliases : [],
      // 有 tags 才带出去：空数组=看过没轴可贴，没有字段=还没标注，两者不能混
      ...(Array.isArray(t.tags) ? { tags: t.tags } : {}),
      // 整理过的时间：待整理横幅和反推页的锁都靠它，别丢
      ...(t.tidiedAt ? { tidiedAt: t.tidiedAt } : {}),
      status: t.status,
      sourceCaptureId: t.sourceCaptureId ?? null,
    })),
    recipes: truth.recipes.map((r) => ({
      id: r.id,
      displayName: r.displayName,
      termIds: r.termIds,
      // 组合顺序：词库里的词和临时手写的那几句，混在一条线上
      ...(Array.isArray(r.items) && r.items.length > 0
        ? {
            items: r.items.map((it) =>
              it.kind === 'term'
                ? { kind: 'term', id: it.id }
                : { kind: 'free', text: it.text },
            ),
          }
        : {}),
      sceneRelation: r.sceneRelation ?? '',
      // 风格快照：配方里存的是当时那五句，不是对风格卡的引用
      ...(r.styleSnapshot ? { styleSnapshot: r.styleSnapshot } : {}),
      sourceCaptureId: r.sourceCaptureId ?? null,
    })),
    prompts: truth.prompts.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      text: p.text,
      sourceCaptureId: p.sourceCaptureId ?? null,
    })),
    styles: (truth.styles || []).map((s) => ({
      id: s.id,
      displayName: s.displayName,
      d4: s.d4,
      d1: s.d1,
      d2: s.d2,
      d3: s.d3,
      d5: s.d5,
      notes: s.notes ?? {},
      tone: s.tone ?? '',
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    })),
  };
}

/**
 * 原子写入：先写 .tmp，再改名覆盖。任何一步失败都不破坏旧文件。
 */
export async function writeAtomic(file, content) {
  const dir = path.dirname(file);
  await mkdir(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, content, 'utf8');
    // Windows 上 rename 偶发 EPERM/EBUSY（另一个进程正读这个文件），等几十毫秒再来
    for (let i = 0; ; i += 1) {
      try {
        await rename(tmp, file);
        break;
      } catch (err) {
        if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
        await new Promise((r) => setTimeout(r, 30 * (i + 1)));
      }
    }
  } catch (err) {
    try { await unlink(tmp); } catch { /* 清理失败不重要 */ }
    throw err;
  }
}

/**
 * 完整编译。返回 { ok, library?, errors, warnings, counts? }。
 * 不抛异常给调用方（除了读真源时的 IO 错误），方便 server 和测试用。
 */
export async function compile() {
  // 分类清单要先读：下面的白名单校验靠它
  await loadCategories();

  let truth;
  try {
    truth = await readTruth();
  } catch (err) {
    return { ok: false, errors: [err.message], warnings: [] };
  }

  const { errors, warnings } = validate(truth);
  if (errors.length > 0) {
    return { ok: false, errors, warnings };
  }

  const library = buildLibrary(truth);
  const json = `${JSON.stringify(library, null, 2)}\n`;
  await writeAtomic(RUNTIME_FILE, json);

  return { ok: true, library, errors: [], warnings, counts: library.counts };
}

// ---------- CLI ----------

function stripBOMLocal(text) {
  return String(text ?? '').replace(/^\uFEFF/, '');
}

const isMain = process.argv[1]
  && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  // 程序目录已经不是库。命令行直接跑编译前，先按本机清单切到当前库，
  // 否则会拿着只剩规则文件的程序目录去编，报"terms.json 不存在"。
  // 这里只读清单拿 current 路径，不 import libraries.mjs（它会反过来 import 本文件）。
  const registryFile = path.join(APP_ROOT, '.libraries.json');
  if (existsSync(registryFile)) {
    try {
      const doc = JSON.parse(stripBOMLocal(await readFile(registryFile, 'utf8')));
      const current = doc?.current;
      if (typeof current === 'string' && current && existsSync(current)) {
        setLibraryRoot(current);
        syncPaths();
      }
    } catch { /* 清单坏了就用默认，compile 自己会报错说明 */ }
  }

  const result = await compile();

  if (!result.ok) {
    console.error('编译失败，runtime\\library.json 未改动：\n');
    for (const e of result.errors) console.error(`  ✗ ${e}`);
    if (result.warnings.length) {
      console.error('\n警告：');
      for (const w of result.warnings) console.error(`  ! ${w}`);
    }
    process.exit(1);
  }

  const c = result.counts;
  console.log('编译通过，已生成 runtime\\library.json');
  console.log(`  词 ${c.terms} 条 / 配方 ${c.recipes} 张 / 完整 Prompt ${c.prompts} 条 / 风格卡 ${c.styles} 张`);
  console.log(`  原始收录 ${c.captures} 条（待整理 ${c.pending}，待复核 ${c.needsReview}）`);
  console.log(`  生成时间 ${result.library.generatedAt}`);
  if (result.warnings.length) {
    console.log('\n警告（不阻断编译）：');
    for (const w of result.warnings) console.log(`  ! ${w}`);
  }
}
