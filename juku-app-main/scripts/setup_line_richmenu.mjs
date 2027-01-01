#!/usr/bin/env node
/**
 * YAMATEGAKUINKOUKOUBU (@397uppju) 用 超薄型リッチメニュー (2500x400) 登録スクリプト
 *
 * 使い方 (プロジェクトルートで実行):
 *   1. 一覧確認:
 *      node scripts/setup_line_richmenu.mjs --list
 *   2. 事前チェック (DB/LINEへの変更なし):
 *      node scripts/setup_line_richmenu.mjs --image scripts/richmenu_ylog_2500x400.png --dry-run
 *   3. 本登録 (デフォルトリッチメニューに設定):
 *      node scripts/setup_line_richmenu.mjs --image scripts/richmenu_ylog_2500x400.png
 *   4. 旧デフォルトも削除して本登録:
 *      node scripts/setup_line_richmenu.mjs --image scripts/richmenu_ylog_2500x400.png --delete-old
 *   5. デフォルト解除:
 *      node scripts/setup_line_richmenu.mjs --unset
 *
 * 安全ガード:
 * - LINE_CHANNEL_ACCESS_TOKEN の値は絶対に画面・ログへ出力しません。
 * - GET /v2/bot/info の basicId が "@397uppju" と一致しない場合は即時停止します
 *   (別運用中の「山手学院高校部」アカウント誤操作を防止)。
 * - PNGの寸法 (2500x400) と容量 (1MB以下) をアップロード前に検証します。
 * - 途中失敗時は作成したリッチメニューを自動削除してロールバックします。
 */

import fs from "node:fs";
import path from "node:path";

const EXPECTED_BASIC_ID = "@397uppju";
const EXPECTED_WIDTH = 2500;
const EXPECTED_HEIGHT = 400;
const MAX_IMAGE_BYTES = 1024 * 1024; // 1MB

const RICH_MENU_BODY = {
  size: {
    width: EXPECTED_WIDTH,
    height: EXPECTED_HEIGHT,
  },
  selected: true,
  name: "Y-Log_3campuses_slim_2500x400",
  chatBarText: "メニュー",
  areas: [
    {
      bounds: { x: 0, y: 0, width: 850, height: 400 },
      action: {
        type: "uri",
        label: "Y-Log",
        uri: "https://liff.line.me/2013510123-ZaLGbIrD",
      },
    },
    {
      bounds: { x: 850, y: 0, width: 550, height: 400 },
      action: {
        type: "uri",
        label: "EX校",
        uri: "https://high.yamate-gakuin.co.jp/ygkex/",
      },
    },
    {
      bounds: { x: 1400, y: 0, width: 550, height: 400 },
      action: {
        type: "uri",
        label: "本川越校",
        uri: "https://high.yamate-gakuin.co.jp/ygkhon/",
      },
    },
    {
      bounds: { x: 1950, y: 0, width: 550, height: 400 },
      action: {
        type: "uri",
        label: "所沢校",
        uri: "https://high.yamate-gakuin.co.jp/ygktz/",
      },
    },
  ],
};

function parseArgs(argv) {
  const args = {
    image: path.join("scripts", "richmenu_ylog_2500x400.png"),
    dryRun: false,
    deleteOld: false,
    list: false,
    unset: false,
    allowBasicId: EXPECTED_BASIC_ID,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--image" && argv[i + 1]) {
      args.image = argv[++i];
    } else if (a === "--dry-run") {
      args.dryRun = true;
    } else if (a === "--delete-old") {
      args.deleteOld = true;
    } else if (a === "--list") {
      args.list = true;
    } else if (a === "--unset") {
      args.unset = true;
    } else if (a === "--help" || a === "-h") {
      args.help = true;
    } else {
      throw new Error(`不明な引数です: ${a} (--help で使い方を確認)`);
    }
  }
  return args;
}

function readEnvValueFromFile(filePath, key) {
  if (!fs.existsSync(filePath)) return "";
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const k = line.slice(0, eqIdx).trim();
    if (k !== key) continue;
    let v = line.slice(eqIdx + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    return v.trim();
  }
  return "";
}

function loadChannelAccessToken() {
  const fromEnv = (process.env.LINE_CHANNEL_ACCESS_TOKEN || "").trim();
  if (fromEnv) return fromEnv;
  const fromLocal = readEnvValueFromFile(path.resolve(".env.local"), "LINE_CHANNEL_ACCESS_TOKEN");
  if (fromLocal) return fromLocal;
  const fromDotEnv = readEnvValueFromFile(path.resolve(".env"), "LINE_CHANNEL_ACCESS_TOKEN");
  return fromDotEnv;
}

function inspectPngImage(imagePath) {
  const resolved = path.resolve(imagePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`画像ファイルが見つかりません: ${resolved}`);
  }
  const buf = fs.readFileSync(resolved);
  if (buf.length > MAX_IMAGE_BYTES) {
    throw new Error(`画像サイズが1MBを超えています (${buf.length.toLocaleString()} bytes)`);
  }
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(pngSig)) {
    throw new Error("PNG形式のファイルではありません。");
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width !== EXPECTED_WIDTH || height !== EXPECTED_HEIGHT) {
    throw new Error(`画像サイズが ${width}x${height} です (${EXPECTED_WIDTH}x${EXPECTED_HEIGHT} が必要)`);
  }
  return { resolved, buf, width, height, bytes: buf.length };
}

async function lineRequest(token, url, options = {}) {
  const headers = {
    Authorization: `Bearer ${token}`,
    ...(options.headers || {}),
  };
  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  if (!res.ok) {
    const detail = json ? JSON.stringify(json) : text.slice(0, 300);
    throw new Error(`LINE API エラー (${res.status}) ${url}: ${detail}`);
  }
  return json;
}

async function verifyTargetAccount(token, expectedBasicId) {
  const info = await lineRequest(token, "https://api.line.me/v2/bot/info");
  console.log(`[アカウント確認] displayName="${info.displayName}" basicId="${info.basicId}"`);
  if (info.basicId !== expectedBasicId) {
    throw new Error(
      `[安全停止] 対象外のアカウントです (期待=${expectedBasicId}, 実際=${info.basicId})。\n` +
        `別運用アカウントを保護するため処理を中止しました。LINE_CHANNEL_ACCESS_TOKEN を確認してください。`
    );
  }
  return info;
}

async function getCurrentDefaultRichMenuId(token) {
  try {
    const res = await lineRequest(token, "https://api.line.me/v2/bot/user/all/richmenu");
    return res?.richMenuId || null;
  } catch (err) {
    if (String(err.message).includes("(404)")) {
      return null;
    }
    throw err;
  }
}

async function deleteRichMenu(token, richMenuId) {
  await lineRequest(token, `https://api.line.me/v2/bot/richmenu/${encodeURIComponent(richMenuId)}`, {
    method: "DELETE",
  });
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log(
      [
        "使い方:",
        "  node scripts/setup_line_richmenu.mjs --image scripts/richmenu_ylog_2500x400.png --dry-run",
        "  node scripts/setup_line_richmenu.mjs --image scripts/richmenu_ylog_2500x400.png",
        "  node scripts/setup_line_richmenu.mjs --image scripts/richmenu_ylog_2500x400.png --delete-old",
        "  node scripts/setup_line_richmenu.mjs --list",
        "  node scripts/setup_line_richmenu.mjs --unset",
      ].join("\n")
    );
    return;
  }

  const token = loadChannelAccessToken();
  if (!token) {
    if (args.dryRun) {
      const imgInfo = inspectPngImage(args.image);
      console.log(
        `[画像検証OK] ${imgInfo.resolved} (${imgInfo.width}x${imgInfo.height}, ${(imgInfo.bytes / 1024).toFixed(1)} KB)`
      );
      console.log("[設定内容]\n" + JSON.stringify(RICH_MENU_BODY, null, 2));
      console.log(
        "\n[注意] LINE_CHANNEL_ACCESS_TOKEN が未設定のため、アカウント確認のみスキップしました。\n" +
          "実登録前に、再発行済みの @397uppju 長期トークンを環境変数または .env.local に設定してください。"
      );
      return;
    }
    throw new Error(
      "LINE_CHANNEL_ACCESS_TOKEN が見つかりません。\n" +
        "環境変数またはプロジェクト直下の .env.local に @397uppju の長期チャネルアクセストークンを設定してください。"
    );
  }

  // 必ず最初に対象アカウント (@397uppju) であることを確認
  await verifyTargetAccount(token, args.allowBasicId);

  if (args.list) {
    const defaultId = await getCurrentDefaultRichMenuId(token);
    const listRes = await lineRequest(token, "https://api.line.me/v2/bot/richmenu/list");
    const menus = listRes?.richmenus || [];
    console.log(`[現在のデフォルト] ${defaultId || "(未設定)"}`);
    console.log(`[登録済みリッチメニュー] ${menus.length}件`);
    for (const m of menus) {
      const mark = m.richMenuId === defaultId ? " [DEFAULT]" : "";
      console.log(`  - ${m.richMenuId}${mark} | name="${m.name}" | ${m.size.width}x${m.size.height}`);
    }
    return;
  }

  if (args.unset) {
    await lineRequest(token, "https://api.line.me/v2/bot/user/all/richmenu", {
      method: "DELETE",
    });
    console.log("[完了] デフォルトリッチメニューを解除しました。");
    return;
  }

  const imgInfo = inspectPngImage(args.image);
  console.log(
    `[画像検証OK] ${imgInfo.resolved} (${imgInfo.width}x${imgInfo.height}, ${(imgInfo.bytes / 1024).toFixed(1)} KB)`
  );

  const prevDefaultId = await getCurrentDefaultRichMenuId(token);
  console.log(`[変更前デフォルト] ${prevDefaultId || "(未設定)"}`);

  if (args.dryRun) {
    console.log("[DRY-RUN] 登録するリッチメニュー定義:\n" + JSON.stringify(RICH_MENU_BODY, null, 2));
    console.log("[DRY-RUN] LINE側への変更は行っていません。");
    return;
  }

  // 1. リッチメニュー作成
  const created = await lineRequest(token, "https://api.line.me/v2/bot/richmenu", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(RICH_MENU_BODY),
  });
  const newRichMenuId = created?.richMenuId;
  if (!newRichMenuId) {
    throw new Error("richMenuId の取得に失敗しました。");
  }
  console.log(`[1/3] リッチメニュー作成完了: ${newRichMenuId}`);

  try {
    // 2. 画像アップロード (api-data.line.me)
    await lineRequest(
      token,
      `https://api-data.line.me/v2/bot/richmenu/${encodeURIComponent(newRichMenuId)}/content`,
      {
        method: "POST",
        headers: { "Content-Type": "image/png" },
        body: imgInfo.buf,
      }
    );
    console.log("[2/3] 画像アップロード完了");

    // 3. デフォルトリッチメニューに設定
    await lineRequest(
      token,
      `https://api.line.me/v2/bot/user/all/richmenu/${encodeURIComponent(newRichMenuId)}`,
      { method: "POST" }
    );
    console.log(`[3/3] デフォルトリッチメニューに設定完了: ${newRichMenuId}`);
  } catch (err) {
    console.error("[ロールバック] 途中失敗のため作成したリッチメニューを削除します...");
    try {
      await deleteRichMenu(token, newRichMenuId);
      console.error(`[ロールバック完了] ${newRichMenuId} を削除しました。`);
    } catch (rbErr) {
      console.error(`[ロールバック失敗] 手動削除してください (${newRichMenuId}): ${rbErr.message}`);
    }
    throw err;
  }

  if (args.deleteOld && prevDefaultId && prevDefaultId !== newRichMenuId) {
    await deleteRichMenu(token, prevDefaultId);
    console.log(`[掃除完了] 旧デフォルトリッチメニューを削除しました: ${prevDefaultId}`);
  } else if (prevDefaultId && prevDefaultId !== newRichMenuId) {
    console.log(
      `[参考] 旧デフォルト (${prevDefaultId}) はロールバック用に残しています。\n` +
        `       不要であれば --delete-old を付けて再実行するか、APIで削除してください。`
    );
  }

  console.log("\n完了しました。スマホのLINEで @397uppju のトーク画面を開き直して確認してください。");
}

main().catch((err) => {
  console.error(`\n[エラー] ${err.message || err}`);
  process.exit(1);
});
