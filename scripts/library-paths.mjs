// 多资源库 · 路径解析（唯一决定「数据在哪个文件夹」的地方）
//
// 一个库 = 一个独立文件夹：
//   <库文件夹>\data\      真源（词、配方、Prompt、风格卡、收录、判定轴）
//   <库文件夹>\runtime\   派生（编译结果、任务记录、快照）
//   <库文件夹>\.library.json  这个文件夹是个库的身份证
//
// 程序自己的东西（server、extension、scripts、agent、docs、tests）永远在
// APP_ROOT，不跟库走。助手那套 runtime\agent 也留在 APP_ROOT（第 3 批再搬）。
//
// 为什么用「一个可变的地方 + 到处来问」而不是环境变量：
//   服务是长驻进程，切库不需要重启，所以只能运行时改。这个文件就是那个开关。

import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const APP_RUNTIME_DIR = path.join(APP_ROOT, 'runtime');

// 当前库的根目录。默认就是这个程序目录 —— 也就是老行为，零迁移。
let libraryRoot = APP_ROOT;

/** 当前库根目录 */
export function getLibraryRoot() {
  return libraryRoot;
}

/** 切到某个库根目录（不做校验，校验在 libraries.mjs 里） */
export function setLibraryRoot(root) {
  libraryRoot = path.resolve(root);
  return libraryRoot;
}

/** 现在用的是不是程序目录本身 */
export function isUsingAppRoot() {
  return path.resolve(libraryRoot) === path.resolve(APP_ROOT);
}

/** 当前库的 data 目录 */
export function dataDir() {
  return path.join(libraryRoot, 'data');
}

/** 当前库的 runtime 目录 */
export function runtimeDir() {
  return path.join(libraryRoot, 'runtime');
}

/** 当前库编译出来的 library.json */
export function libraryRuntimeFile() {
  return path.join(runtimeDir(), 'library.json');
}

/** 当前库 data 下的某个文件 */
export function dataFile(name) {
  return path.join(dataDir(), name);
}

/** 当前库 runtime 下的某个子目录 */
export function runtimeSub(name) {
  return path.join(runtimeDir(), name);
}

/**
 * 公共判定轴（所有库共享的那一份）。
 *
 * 判定轴是「规则」不是「内容」：怎么给词打标签，跟这个库收了什么图无关。
 * 所以公共那部分放在程序目录，每个库都自动继承，新库不用再配。
 *
 * 库想加自己的轴，就写在自己文件夹的 data\axes.json 里，
 * 跟公共的合并后生效（同名的库里的优先，可以覆盖）。
 */
export function sharedAxesFile() {
  return path.join(APP_ROOT, 'data', 'axes.json');
}

/** 当前库自己的轴文件（可选，没有就只用公共的） */
export function libraryAxesFile() {
  return path.join(libraryRoot, 'data', 'axes.json');
}

/**
 * 分类清单。跟判定轴一样是「规则」不是「内容」：
 * 库里收什么图跟有哪些分类无关，所以放程序目录、所有库共用。
 */
export function sharedCategoriesFile() {
  return path.join(APP_ROOT, 'data', 'categories.json');
}
