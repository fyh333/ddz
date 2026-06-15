export function roomSearchEnabled(args: string[]) {
  return args.includes('--room-search');
}

export function mainMenuItems(searchEnabled: boolean) {
  return searchEnabled
    ? ['创建房间', '搜索局域网房间', '手动加入房间', '退出']
    : ['创建房间', '手动加入房间', '退出'];
}
