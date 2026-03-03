/**
 * 天気通知SlackBot - Google Apps Script
 * livedoor天気互換APIで天気を取得し、Slack／LINEに通知する
 */

/** livedoor天気互換APIのベースURL（weather.tsukumijima.net） */
var WEATHER_API_BASE = 'https://weather.tsukumijima.net/api/forecast/city/';

/** LINE Messaging API の push メッセージ用エンドポイント */
var LINE_PUSH_API = 'https://api.line.me/v2/bot/message/push';

/**
 * 天気を取得してSlackに投稿する（メイン処理）
 * トリガーで定期実行するか、手動で実行する
 */
function postWeatherToSlack() {
  var webhookUrl = getSlackWebhookUrl();
  if (!webhookUrl) {
    throw new Error('SlackのWebhook URLが設定されていません。スクリプトプロパティで SLACK_WEBHOOK_URL を設定してください。');
  }

  var cityId = getCityId();
  var weatherData = getWeatherData(cityId);
  var today = getTodaysForecast(weatherData);

  if (!today) {
    throw new Error('今日の天気データを取得できませんでした。');
  }

  var title = weatherData.location ? (weatherData.location.prefecture + ' ' + weatherData.location.city) : '天気';
  var message = formatSlackMessage(today, title);
  postToSlack(webhookUrl, message);
}

/**
 * 天気APIからデータを取得する
 * @param {string} cityId - 都市ID（例: 130010=東京）
 * @returns {Object} APIのJSONレスポンス
 */
function getWeatherData(cityId) {
  var url = WEATHER_API_BASE + cityId;
  var response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });

  if (response.getResponseCode() !== 200) {
    throw new Error('天気APIの取得に失敗しました: ' + response.getResponseCode());
  }

  return JSON.parse(response.getContentText());
}

/**
 * 今日の予報だけを取り出す
 * @param {Object} weatherData - getWeatherDataの戻り値
 * @returns {Object|null} dateLabelが「今日」のforecastオブジェクト
 */
function getTodaysForecast(weatherData) {
  var forecasts = weatherData.forecasts || [];
  for (var i = 0; i < forecasts.length; i++) {
    if (forecasts[i].dateLabel === '今日') {
      return forecasts[i];
    }
  }
  return null;
}

/**
 * 週間の予報一覧を取り出す（APIで取得できる全日分）
 * @param {Object} weatherData - getWeatherDataの戻り値
 * @returns {Array.<Object>} forecastオブジェクトの配列
 */
function getWeeklyForecasts(weatherData) {
  return weatherData.forecasts || [];
}

/**
 * 天気のtelop（例: 晴れ・曇り・雨）に対応する絵文字を返す
 * @param {string} telop - 天気予報のテロップ
 * @returns {string} 絵文字
 */
function getWeatherEmoji(telop) {
  if (!telop) return '🌡';
  if (telop.indexOf('晴') !== -1) return '☀️';
  if (telop.indexOf('曇') !== -1) return '☁️';
  if (telop.indexOf('雨') !== -1) return '🌧';
  if (telop.indexOf('雪') !== -1) return '❄️';
  if (telop.indexOf('雷') !== -1) return '⛈';
  if (telop.indexOf('霧') !== -1 || telop.indexOf('靄') !== -1) return '🌫';
  return '🌡';
}

/**
 * Slack用のメッセージをBlock Kitで組み立てる（今日の天気・見やすく整形）
 * @param {Object} forecast - 今日の予報オブジェクト
 * @param {string} locationTitle - 地域名（例: 東京都 東京）
 * @returns {Object} Slackの payload（text と blocks）
 */
function formatSlackMessage(forecast, locationTitle) {
  var telop = forecast.telop || '—';
  var emoji = getWeatherEmoji(telop);
  var maxTemp = (forecast.temperature && forecast.temperature.max && forecast.temperature.max.celsius)
    ? forecast.temperature.max.celsius + '℃'
    : '—';
  var minTemp = (forecast.temperature && forecast.temperature.min && forecast.temperature.min.celsius)
    ? forecast.temperature.min.celsius + '℃'
    : '—';

  var rain = forecast.chanceOfRain || {};
  var rainLines = [];
  var labels = { T00_06: '0-6時', T06_12: '6-12時', T12_18: '12-18時', T18_24: '18-24時' };
  for (var key in labels) {
    if (rain[key]) {
      rainLines.push(labels[key] + ': ' + rain[key]);
    }
  }
  var rainText = rainLines.length > 0 ? rainLines.join('  ·  ') : '—';

  var fallbackText = '【' + locationTitle + '】今日の天気: ' + telop + ' 最高' + maxTemp + ' 最低' + minTemp;

  var blocks = [
    {
      type: 'header',
      text: { type: 'plain_text', text: emoji + '  ' + locationTitle + ' 今日の天気', emoji: true }
    },
    { type: 'divider' },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: '*天気*\n' + telop },
        { type: 'mrkdwn', text: '*気温*\n最高 ' + maxTemp + '  /  最低 ' + minTemp }
      ]
    },
    {
      type: 'section',
      text: { type: 'mrkdwn', text: '*降水確率*\n' + rainText }
    }
  ];

  return { text: fallbackText, blocks: blocks };
}

/**
 * 週間天気用のSlackメッセージをBlock Kitで組み立てる
 * @param {Array.<Object>} forecasts - 予報オブジェクトの配列（getWeeklyForecastsの戻り値）
 * @param {string} locationTitle - 地域名（例: 東京都 東京）
 * @returns {Object} Slackの payload（text と blocks）
 */
function formatWeeklySlackMessage(forecasts, locationTitle) {
  if (!forecasts || forecasts.length === 0) {
    return { text: locationTitle + ' の週間天気データがありません。' };
  }

  var blocks = [
    {
      type: 'header',
      text: { type: 'plain_text', text: '📅  ' + locationTitle + ' 週間天気予報', emoji: true }
    },
    { type: 'divider' }
  ];

  var fallbackParts = [];

  for (var i = 0; i < forecasts.length; i++) {
    var f = forecasts[i];
    var label = f.dateLabel || (f.date ? f.date.replace(/-/g, '/') : '');
    var telop = f.telop || '—';
    var emoji = getWeatherEmoji(telop);
    var maxTemp = (f.temperature && f.temperature.max && f.temperature.max.celsius)
      ? f.temperature.max.celsius + '℃'
      : '—';
    var minTemp = (f.temperature && f.temperature.min && f.temperature.min.celsius)
      ? f.temperature.min.celsius + '℃'
      : '—';

    var rain = f.chanceOfRain || {};
    var rainParts = [];
    var labels = { T00_06: '0-6', T06_12: '6-12', T12_18: '12-18', T18_24: '18-24' };
    for (var key in labels) {
      if (rain[key]) rainParts.push(labels[key] + '時 ' + rain[key]);
    }
    var rainText = rainParts.length > 0 ? rainParts.join(' / ') : '—';

    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: '*' + label + '*  ' + emoji + ' ' + telop + '\n' +
          '最高 ' + maxTemp + '  ·  最低 ' + minTemp + '\n' +
          '降水: ' + rainText
      }
    });
    fallbackParts.push(label + ' ' + telop + ' ' + maxTemp + '/' + minTemp);
  }

  return {
    text: '【' + locationTitle + '】週間天気: ' + fallbackParts.join(' | '),
    blocks: blocks
  };
}

/**
 * 週間の天気を取得してSlackに投稿する
 * トリガーで定期実行するか、手動で実行する（例: 毎週日曜夜など）
 */
function postWeeklyWeatherToSlack() {
  var webhookUrl = getSlackWebhookUrl();
  if (!webhookUrl) {
    throw new Error('SlackのWebhook URLが設定されていません。スクリプトプロパティで SLACK_WEBHOOK_URL を設定してください。');
  }

  var cityId = getCityId();
  var weatherData = getWeatherData(cityId);
  var weekly = getWeeklyForecasts(weatherData);

  if (!weekly || weekly.length === 0) {
    throw new Error('週間の天気データを取得できませんでした。');
  }

  var title = weatherData.location
    ? (weatherData.location.prefecture + ' ' + weatherData.location.city)
    : '天気';
  var message = formatWeeklySlackMessage(weekly, title);
  postToSlack(webhookUrl, message);
}

/**
 * Slackに投稿する（Incoming Webhook）
 * Webhook作成時に投稿先チャンネルを「天気通知」に指定すること
 * payload.blocks がある場合はBlock Kitでリッチ表示する
 * @param {string} webhookUrl - Slack Incoming Webhook URL
 * @param {Object} payload - text 必須。blocks は任意
 */
function postToSlack(webhookUrl, payload) {
  var body = { text: payload.text };
  if (payload.blocks && payload.blocks.length > 0) {
    body.blocks = payload.blocks;
  }

  var options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  };

  var response = UrlFetchApp.fetch(webhookUrl, options);
  if (response.getResponseCode() !== 200) {
    throw new Error('Slackへの投稿に失敗しました: ' + response.getResponseCode() + ' ' + response.getContentText());
  }
}

/**
 * スクリプトプロパティからSlack Webhook URLを取得
 * @returns {string|null}
 */
function getSlackWebhookUrl() {
  return PropertiesService.getScriptProperties().getProperty('SLACK_WEBHOOK_URL');
}

/**
 * スクリプトプロパティから都市IDを取得（未設定時は東京 130010）
 * @returns {string}
 */
function getCityId() {
  var id = PropertiesService.getScriptProperties().getProperty('WEATHER_CITY_ID');
  return id || '130010';
}

// ========== LINE 送信 ==========

/**
 * スクリプトプロパティからLINE Channel Access Tokenを取得
 * @returns {string|null}
 */
function getLineChannelAccessToken() {
  return PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN');
}

/**
 * スクリプトプロパティからLINEの送信先ID一覧を取得（ユーザーID・グループIDのカンマ区切り）
 * @returns {Array.<string>} 送信先IDの配列（空の場合は空配列）
 */
function getLineTargetIds() {
  var raw = PropertiesService.getScriptProperties().getProperty('LINE_TARGET_IDS');
  if (!raw || String(raw).trim() === '') return [];
  return raw.split(',').map(function(s) { return s.trim(); }).filter(function(s) { return s.length > 0; });
}

/**
 * LINEに1件のプッシュメッセージを送信する（指定のユーザーまたはグループへ）
 * @param {string} toId - 送信先のユーザーID または グループID
 * @param {string} text - 送信するテキスト（5000文字以内）
 */
function postToLine(toId, text) {
  var token = getLineChannelAccessToken();
  if (!token) {
    throw new Error('LINEのChannel Access Tokenが設定されていません。スクリプトプロパティで LINE_CHANNEL_ACCESS_TOKEN を設定してください。');
  }
  var payload = {
    to: toId,
    messages: [{ type: 'text', text: text }]
  };
  var options = {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };
  var response = UrlFetchApp.fetch(LINE_PUSH_API, options);
  if (response.getResponseCode() !== 200) {
    throw new Error('LINEへの送信に失敗しました（' + toId + '）: ' + response.getResponseCode() + ' ' + response.getContentText());
  }
}

/**
 * 登録済みの全LINE送信先（ユーザー・グループ）に同じテキストを送信する
 * @param {string} text - 送信するテキスト
 */
function sendToAllLineTargets(text) {
  var token = getLineChannelAccessToken();
  if (!token) {
    throw new Error('LINEのChannel Access Tokenが設定されていません。スクリプトプロパティで LINE_CHANNEL_ACCESS_TOKEN を設定してください。');
  }
  var ids = getLineTargetIds();
  if (ids.length === 0) {
    throw new Error('LINEの送信先が1件も設定されていません。スクリプトプロパティで LINE_TARGET_IDS にユーザーIDまたはグループIDをカンマ区切りで設定してください。');
  }
  for (var i = 0; i < ids.length; i++) {
    postToLine(ids[i], text);
  }
}

/**
 * 今日の天気をLINE用のテキストに整形する
 * @param {Object} forecast - 今日の予報オブジェクト
 * @param {string} locationTitle - 地域名
 * @returns {string}
 */
function formatLineMessageToday(forecast, locationTitle) {
  var telop = forecast.telop || '—';
  var emoji = getWeatherEmoji(telop);
  var maxTemp = (forecast.temperature && forecast.temperature.max && forecast.temperature.max.celsius)
    ? forecast.temperature.max.celsius + '℃'
    : '—';
  var minTemp = (forecast.temperature && forecast.temperature.min && forecast.temperature.min.celsius)
    ? forecast.temperature.min.celsius + '℃'
    : '—';
  var rain = forecast.chanceOfRain || {};
  var labels = { T00_06: '0-6時', T06_12: '6-12時', T12_18: '12-18時', T18_24: '18-24時' };
  var rainLines = [];
  for (var key in labels) {
    if (rain[key]) rainLines.push(labels[key] + ': ' + rain[key]);
  }
  var rainText = rainLines.length > 0 ? rainLines.join(' / ') : '—';
  return [
    emoji + ' 【' + locationTitle + '】今日の天気',
    '',
    '天気: ' + telop,
    '最高気温: ' + maxTemp,
    '最低気温: ' + minTemp,
    '降水確率: ' + rainText
  ].join('\n');
}

/**
 * 週間天気をLINE用のテキストに整形する
 * @param {Array.<Object>} forecasts - 予報の配列
 * @param {string} locationTitle - 地域名
 * @returns {string}
 */
function formatLineMessageWeekly(forecasts, locationTitle) {
  if (!forecasts || forecasts.length === 0) {
    return '【' + locationTitle + '】週間天気のデータがありません。';
  }
  var lines = ['📅 【' + locationTitle + '】週間天気予報', ''];
  for (var i = 0; i < forecasts.length; i++) {
    var f = forecasts[i];
    var label = f.dateLabel || (f.date ? f.date.replace(/-/g, '/') : '');
    var telop = f.telop || '—';
    var emoji = getWeatherEmoji(telop);
    var maxTemp = (f.temperature && f.temperature.max && f.temperature.max.celsius)
      ? f.temperature.max.celsius + '℃'
      : '—';
    var minTemp = (f.temperature && f.temperature.min && f.temperature.min.celsius)
      ? f.temperature.min.celsius + '℃'
      : '—';
    var rain = f.chanceOfRain || {};
    var rainParts = [];
    var lbl = { T00_06: '0-6', T06_12: '6-12', T12_18: '12-18', T18_24: '18-24' };
    for (var key in lbl) {
      if (rain[key]) rainParts.push(lbl[key] + '時 ' + rain[key]);
    }
    var rainText = rainParts.length > 0 ? rainParts.join(' / ') : '—';
    lines.push('■ ' + label + '  ' + emoji + ' ' + telop);
    lines.push('  最高 ' + maxTemp + '  最低 ' + minTemp + '  降水: ' + rainText);
    lines.push('');
  }
  return lines.join('\n').trim();
}

/**
 * 今日の天気を取得し、LINEの指定ユーザー・グループに送信する
 */
function postWeatherToLine() {
  var cityId = getCityId();
  var weatherData = getWeatherData(cityId);
  var today = getTodaysForecast(weatherData);
  if (!today) {
    throw new Error('今日の天気データを取得できませんでした。');
  }
  var title = weatherData.location
    ? (weatherData.location.prefecture + ' ' + weatherData.location.city)
    : '天気';
  var text = formatLineMessageToday(today, title);
  sendToAllLineTargets(text);
}

/**
 * 週間の天気を取得し、LINEの指定ユーザー・グループに送信する
 */
function postWeeklyWeatherToLine() {
  var cityId = getCityId();
  var weatherData = getWeatherData(cityId);
  var weekly = getWeeklyForecasts(weatherData);
  if (!weekly || weekly.length === 0) {
    throw new Error('週間の天気データを取得できませんでした。');
  }
  var title = weatherData.location
    ? (weatherData.location.prefecture + ' ' + weatherData.location.city)
    : '天気';
  var text = formatLineMessageWeekly(weekly, title);
  sendToAllLineTargets(text);
}

/**
 * 旧名称の myFunction：postWeatherToSlack を実行する
 */
function myFunction() {
  postWeatherToSlack();
}
