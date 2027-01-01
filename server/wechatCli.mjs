import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from './env.mjs';
import { initProviderRegistry } from './providers/registry.mjs';
import {
  fetchWechatFollowers,
  formatBeijingTime,
  getAccessToken,
  getWechatConfig,
  getWechatStatus,
  maskSecretValue,
} from './wechatNotify.mjs';
import {
  getAlertEngineConfig,
  sendDailyHealthCheck,
  sendTestWechatAlert,
} from './alertEngine.mjs';
import { listSyncedUserIds, readUserSyncedAlerts } from './syncStore.mjs';
import { findUsernameByUid } from './auth.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

loadEnvFile(ROOT_DIR);

const [, , cmd = 'status', arg1] = process.argv;

function printHelp() {
  console.log(`GZchart 微信测试号联调工具

用法:
  node server/wechatCli.mjs status           查看配置状态并验证 access_token
  node server/wechatCli.mjs followers        拉取测试号关注用户列表（获取 OpenID）
  node server/wechatCli.mjs test [openId]    发送一条测试价格告警模板消息
  node server/wechatCli.mjs daily [openId]   发送一条每日监控在线自检消息
`);
}

async function main() {
  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    printHelp();
    return;
  }

  const wechatCfg = getWechatConfig();
  const engineCfg = getAlertEngineConfig();

  if (cmd === 'status') {
    const status = getWechatStatus();
    const syncedUids = listSyncedUserIds();
    let totalAlerts = 0;
    let activeAlerts = 0;
    for (const uid of syncedUids) {
      const data = readUserSyncedAlerts(uid);
      const list = data?.alerts || [];
      totalAlerts += list.length;
      activeAlerts += list.filter((a) => a.status === 'active' && a.notifyWechat !== false).length;
    }

    console.log('=== GZchart 微信告警配置检查 ===');
    console.log(`WECHAT_APP_ID      : ${wechatCfg.appId ? maskSecretValue(wechatCfg.appId) : '(未配置)'}`);
    console.log(`WECHAT_APP_SECRET  : ${wechatCfg.appSecret ? '已配置' : '(未配置)'}`);
    console.log(`WECHAT_OPEN_ID     : ${wechatCfg.openIds.length > 0 ? `${wechatCfg.openIds.length} 个 (${wechatCfg.openIds.map(maskSecretValue).join(', ')})` : '(未配置)'}`);
    console.log(`WECHAT_TEMPLATE_ID : ${wechatCfg.templateId ? maskSecretValue(wechatCfg.templateId) : '(未配置)'}`);
    console.log(`APP_BASE_URL       : ${wechatCfg.appBaseUrl}`);
    console.log(`WECHAT_ALERT_USER  : ${engineCfg.allowedUsers.length > 0 ? engineCfg.allowedUsers.join(', ') : '(全部已同步账号)'}`);
    console.log(`冷却时间           : ${engineCfg.cooldownSec} 秒 (状态复位: ${engineCfg.resetRequired ? '开启' : '关闭'})`);
    console.log(`每日自检           : ${engineCfg.dailyCheckEnabled ? `开启 (每天北京时间 ${engineCfg.dailyCheckTime})` : '关闭'}`);
    console.log(`已同步账号数       : ${syncedUids.length} (${syncedUids.map((u) => findUsernameByUid(u) || u.slice(0, 8)).join(', ') || '无'})`);
    console.log(`云端告警统计       : 总计 ${totalAlerts} 条，运行中且开启微信推送 ${activeAlerts} 条`);
    console.log(`推送就绪状态       : ${status.pushReady ? '✅ 就绪' : '⚠️ 未完整配置'}`);

    if (wechatCfg.configured) {
      try {
        await getAccessToken();
        const refreshed = getWechatStatus();
        console.log(`access_token 验证  : ✅ 获取成功 (有效期至 ${formatBeijingTime(refreshed.tokenExpiresAt)})`);
      } catch (err) {
        console.error(`access_token 验证  : ❌ 失败 -> ${err?.message || err}`);
        process.exitCode = 1;
      }
    }
    return;
  }

  if (cmd === 'followers') {
    const res = await fetchWechatFollowers();
    console.log(`=== 测试号关注用户列表 (共 ${res.total} 人，当前返回 ${res.count} 人) ===`);
    if (res.users.length === 0) {
      console.log('暂无关注用户。请先用主微信扫码关注测试号公众号后再重试。');
      return;
    }
    res.users.forEach((u, idx) => {
      const extra = [u.nickname ? `昵称: ${u.nickname}` : '', u.subscribeTime ? `关注时间: ${u.subscribeTime}` : '']
        .filter(Boolean)
        .join(' | ');
      console.log(`${idx + 1}. OpenID: ${u.openId}${extra ? `  (${extra})` : ''}`);
    });
    console.log('\n可直接写入 .env:');
    console.log(`WECHAT_OPEN_ID=${res.openIds.join(',')}`);
    return;
  }

  if (cmd === 'test') {
    await initProviderRegistry({
      rootDir: ROOT_DIR,
      serverDir: __dirname,
      cacheRoot: path.join(__dirname, '.cache'),
    });
    const res = await sendTestWechatAlert({ openId: arg1 });
    console.log('=== 测试告警发送结果 ===');
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exitCode = 1;
    return;
  }

  if (cmd === 'daily') {
    await initProviderRegistry({
      rootDir: ROOT_DIR,
      serverDir: __dirname,
      cacheRoot: path.join(__dirname, '.cache'),
    });
    const res = await sendDailyHealthCheck({ openId: arg1 });
    console.log('=== 每日监控自检发送结果 ===');
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exitCode = 1;
    return;
  }

  console.error(`未知子命令: ${cmd}`);
  printHelp();
  process.exitCode = 1;
}

main().catch((err) => {
  console.error('[wechatCli] 执行失败:', err?.message || err);
  process.exitCode = 1;
});
