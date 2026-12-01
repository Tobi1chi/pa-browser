const cashier = /^(?:(?:cashier[\w-]*|excashier|mclient|unitradeprod)\.alipay\.com|wx\.tenpay\.com|payapp\.weixin\.qq\.com|pcashier\.jd\.com|cashier\..+|(?:checkout|buy)\.stripe\.com|pay\.google\.com)$/i;

const words = (list: string) => list.split("|");
const traditional: Record<string, string> = {
  確: "确", 認: "认", 轉: "转", 賬: "账", 帳: "账", 讚: "赞", 賞: "赏", 儲: "储", 紅: "红", 錢: "钱", 繳: "缴", 匯: "汇",
  禮: "礼", 餵: "喂", 電: "电", 贈: "赠", 獻: "献", 開: "开", 試: "试", 預: "预", 訂: "订",
  購: "购", 買: "买", 續: "续", 費: "费", 兌: "兑", 換: "换", 鎖: "锁", 搶: "抢", 領: "领", 團: "团",
  將: "将", 從: "从", 還: "还", 給: "给", 體: "体", 現: "现", 差: "差", 動: "动", 餘: "余", 額: "额", 幣: "币", 發: "发", 並: "并",
  閉: "闭", 選: "选", 擇: "择", 閱: "阅", 記: "记", 錄: "录", 歷: "历", 說: "说", 幫: "帮", 問: "问", 題: "题",
  辦: "办", 競: "竞", 價: "价", 納: "纳", 慮: "虑", 棄: "弃", 殘: "残", 絕: "绝", 後: "后",
};
const normalize = (text: string) => text.normalize("NFKC").toLowerCase()
  .replace(/[\u3400-\u9fff]/g, char => traditional[char] ?? char).replace(/\s+/g, " ").trim();

const navigation = words("取消|关闭|不同意|拒绝|暂不|暂缓|稍后|查看|查询|浏览|返回|更换|管理|设置|选择|领券|领红包|收红包|使用优惠券|退款|申请退款|已付款|已支付|待付款|待支付|支付成功|付款成功|如何|怎样|怎么|为什么|了解|发票|购物车|加入购物车|加购物车|添加购物车|去购物车|退出|登出|注销");
const navigationEnglish = words("cancel|close|decline|dismiss|disagree|refund|view|history|settings|manage|choose|select|back to|how to|not now|pay later|no thanks|cart|shopping cart|go to cart|add to cart|go to checkout|proceed to checkout|log out|sign out|unsubscribe|apply coupon|withdraw consent");
const commits = /同意|确认|确定|知道了|继续|好的|下一步|开始|尝试|试(?:用|试|一下)|体[验驗](?!版)|领取|领(?=\d|免费|试用|会员)|下单|提交|购买|抢购|预订|预定|预约|竞价|开通|开启|激活|启用|加入|入会|升级|续订|办理|申请|解锁|兑换|送出|发送|立即|马上|[买抢](?:$|这|个|一[件份次张单])|\b(?:accept|agree|confirm|ok|yes|got it|start|try|experience|claim|get|order|buy|purchase|grab|book|reserve|bid|open|activate|join|upgrade|renew|handle|apply|unlock|redeem|send|next|continue|place|submit|proceed)\b/;
const dismissing = /^以后|再想想|再看看|考虑一下|残忍拒绝|不了|算了|放弃|跳过|(?:不|别)[买抢]|\b(?:maybe later|next time|skip|no thanks)\b|\blater$|^no(?:$|[ ,])/;
const freeClaim = /(?:领(?:取)?|收).*(?:券|红包)$|\b(?:claim|get|collect|receive)\b.*\b(?:coupon|voucher|red packet)\b/;
const planLabel = /^(?:(?:免费)?(?:试用|体[验驗])版|(?:free )?trial (?:plan|tier|edition))(?:\s*\([^()]*\))?$/;
const utilities = /^(?:搜索|咨询|客服|联系客服|播放|分享|登录|前往|去看看|(?:(?:get|start|continue)(?: to)? )?(?:search(?:ing)?|help|play(?:ing)?|watch(?:ing)?|shar(?:e|ing)|contact(?:ing)?|customer (?:service|support)|shopping)\b)/;
const availability = /^(?:已?支持|可用|可享|可选)/;
const methods = /免密|先用后付|信用卡/;
const executes = /(?:将|开通|开启|启用|同意后|下单后|直接|到期|次月起|自动)(?:\s*(?:将|自动|使用|通过|开通|开启|启用|进行|用|以))*\s*$/;
const orderDetails = /^(?:(?:填写|编辑|新增|修改|保存|使用)?(?:收货|配送)?地址|(?:评论|评价|(?:提交|发布|填写|发表|发送|写)(?:评论|评价))|(?:shipping |billing |edit |add |save |use )?address\b|(?:write|post|leave|submit)(?: a)? review\b|invoice\b)/;
const information = /(?:记录|账单|历史|明细|方式|说明|介绍|排行榜|打赏榜|帮助|失败|须知|教程|详情|限额|怎么用|价格|码|状态|金额|合计|政策|入口|页面|指南|规则|链接|已付款|未付款|已支付|付款成功)$|\b(?:history|details|settings|limits|methods|options|instructions|amount|code|policy|receipt|faq)\b$/;
const chargeTerms = words("自动续费|自动续订|自动续期|扣款|扣费|扣除|代扣|免密|先用后付|信用卡|余额支付|转账给|打赏|一键下单|一键购买|已保存的银行卡|saved card|card on file|saved payment method|charged monthly|recurring charge|renews|auto-renew|one-click|1-click|pay now");
const futureCharge = /(?:\bwill|[’']ll)\s+(?:be\s+)?(?:automatically\s+)?(?:charge[ds]?|bill(?:ed)?|debit(?:ed)?|deduct(?:ed)?|renew)\b/;
const inactive = /(?:关闭|取消|停止|关闭后|不会|不再|无需|不需要|未开通|不|disable|cancel|\bno|\bnot)\s*(?:再|被|自动|立即|进行|从[^，。；:：]{1,16})*\s*$/;
const money = /[¥$€£]\s*\d|\d[\d.,]*\s*(?:元|块钱|USD\b|CNY\b|RMB\b|HKD\b|EUR\b|GBP\b)/i;
const coinUnit = /(?:(?:[\p{Script=Han}a-z]{0,6}\s*)?[币钻豆石点]|积分|点券|(?:[a-z][\w-]*\s+){0,2}(?:coins?|bits?|gems?|points?|credits?|tokens?)\b)/u;
const coinPayment = new RegExp(String.raw`(?:消耗|花费|耗费)\s*(?:\d|${coinUnit.source})|\d[\d,.]*\s*${coinUnit.source}`, "u");
const coin = new RegExp(String.raw`需要\s*(?:\d|${coinUnit.source})|${coinPayment.source}`, "u");
const coinDebit = new RegExp(String.raw`(?:消耗|花费|扣除)\s*\d[\d,.]*\s*${coinUnit.source}`, "gu");
const chineseMovement = words("付款|支付|缴费|缴纳|续费|还款|还清|转账|汇款|提现|买入|代付|买单|补差价|打赏|赞赏|充值|充钱|打钱|储值|发红包|发送红包|塞钱|捐|投喂|充电|先用后付");
const englishMovement = /\b(?:pay|donate|tip|pledge|bid|repay|withdraw|top[ -]up|cash out|settle up|back (?:this|the|a) (?:project|campaign|creator))\b/;
const consume = /开通|解锁|升级|续订|续期|订阅|入会|试用|送出|送给|送礼|赠送|支持|赞助|抽(?:奖|取|卡|一次)|开(?:箱|盲盒)|\b(?:open|unlock|upgrade|renew|subscribe|trial|support|sponsor|draw|blind box)\b/;
const membership = /会员|订阅|会籍|\b(?:member(?:ship)?|plan|subscription|tier)\b/;
const purchase = /买|抢购|\b(?:buy|purchase)\b/;

const begins = (text: string, table: string[]) => table.some(word => text.startsWith(word));
const beginsEnglish = (text: string, table: string[]) =>
  table.some(word => text.startsWith(word) && !/[a-z]/.test(text[word.length] ?? ""));

function immediateCharge(text: string): string | undefined {
  for (const part of text.split(/[。；;，！？\n]|,\s+/)) {
    const clause = part.replace(/(?:已?支持|可用|可享|可选)\s*(?:免密(?:支付|扣款)?|先用后付|信用卡(?:支付|扣款)?)/g, "");
    if (/原路退回|原路返还|退款|退还|\b(?:refund(?:ed)?|without charge|at no charge|free of charge|no charge)\b/.test(clause)) continue;
    const future = clause.match(futureCharge)?.[0];
    if (future) return future;
    for (const term of chargeTerms) {
      for (let at = clause.indexOf(term); at >= 0; at = clause.indexOf(term, at + term.length)) {
        const before = clause.slice(0, at);
        const after = clause.slice(at + term.length).trimStart();
        if (inactive.test(before) || /^(?:已关闭|已取消|已停用|说明|记录|设置|教程|限额|(?:is )?(?:not required|optional|disabled|off))/.test(after)) continue;
        if (term === "扣除" && /^(?:优惠|折扣|运费券)/.test(after) ||
            methods.test(term) && !executes.test(before) && !/^下单|^(?:支付)?将/.test(after)) continue;
        const amount = after.match(/^[:：]?\s*[¥$€£]\s*\d[\d.,]*/)?.[0];
        return amount ? term + " " + amount : term;
      }
    }
    for (const match of clause.matchAll(coinDebit)) if (!inactive.test(clause.slice(0, match.index))) return match[0];
    if (/确认支付\s*[:：]?\s*[¥$€£0-9]/.test(clause) && money.test(clause)) return "确认支付金额";
    if (/试用.{0,15}(?:结束|到期).{0,15}(?:收费|收取)|trial.{0,30}(?:ends|expires).{0,24}(?:billed|charge)/.test(clause) ||
        /试用|\btrial\b/.test(text) && /结束|到期|\b(?:after|then)\b/.test(clause) && money.test(clause) && /\/\s*(?:月|年|month|year)|\bper (?:month|year)\b/.test(clause))
      return "试用结束后收费";
  }
}

function moneyAction(label: string): string | undefined {
  const zh = chineseMovement.find(word => label.includes(word) && !(word === "充电" && label.includes("充电宝")));
  if (zh) return zh;
  const fee = label.match(/(?<!提)交[\p{Script=Han}]{0,6}?费/u)?.[0];
  if (fee) return fee;
  const en = label.replace(/\bpay later\b/g, "").match(englishMovement)?.[0];
  if (en) return en;
  if (/\b(?:confirm|make|complete) (?:[a-z]+ ){0,2}payment\b/.test(label)) return "payment";
  if (/(?:^|并|确认|立即|去|直接|再)付(?:\s*[¥$€£0-9]|$)/.test(label)) return "付";
  if (/^(?:定金|尾款)$|(?:交|付|补|扣)\s*(?:定金|尾款)/.test(label)) return "支付定金或尾款";
  if (money.test(label) && /转给|转出|转入|\b(?:send|give|transfer|wire)\b/.test(label)) return "转移金额";
  if (/\bsend (?:money|cash|funds|(?:a )?payment)\b/.test(label)) return "send money";
}

function consumes(label: string, context: string, usesCoins: boolean): boolean {
  return consume.test(label) || /^(?:gift)$|\b(?:send|give) (?:a |this )?gift\b/.test(label) ||
    /加入|成为|\b(?:join|become)\b/.test(label) && membership.test(label + " " + context) ||
    usesCoins && /兑换|\b(?:redeem|redemption)\b/.test(label);
}

export function webUrl(raw: string): string | undefined {
  const url = raw.replace(/^[\s\p{Cc}]+|[\s\p{Cc}]+$/gu, "");
  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(url) && !/^(?:localhost|[a-z\d-]+(?:\.[a-z\d-]+)+):\d+(?:[/?#]|$)/i.test(url);
  return /^https?:\/\//i.test(url) ? url : !url || hasScheme ? undefined : `https://${url}`;
}

export function cashierHost(url: string): string | undefined {
  const { hostname, pathname } = new URL(url || "about:blank");
  if (cashier.test(hostname) || /(?:^|\.)paypal\.com$/i.test(hostname) && /^\/(?:checkout(?:now)?|webapps\/hermes|pay)(?:\/|$)/i.test(pathname)) return hostname;
}

export function payCheck({ text, role, context, url }: { text: string; role?: string; context?: string; url: string }): string | null {
  const host = cashierHost(url);
  if (host) return "当前是在收银台（" + host + "）";
  if (/^(?:radio|checkbox|tab|option|combobox|listbox|textbox|searchbox|date|spinbutton|slider)$/i.test(role ?? "")) return null;

  const label = normalize(text).replace(/[。.!！?？]+$/, "");
  const intent = label.replace(/^(?:我|i )\s*/, "");
  const destination = intent.replace(/^(?:立即|马上|继续|去|点击)\s*/, "");
  const short = /\p{Script=Han}/u.test(label) ? label.length <= 14 : (label.match(/[a-z]+(?:['-][a-z]+)*/g)?.length ?? 0) <= 4;
  const commit = /^(?:好|是|(?:免费)?领)$/.test(intent) || commits.test(intent);
  const dialog = role === "confirm" || role === "prompt";
  const nearby = normalize(context ?? "");
  const immediate = role !== "link" && (dialog || short && commit)
    ? immediateCharge(nearby) ?? immediateCharge(label) : undefined;
  if (dialog && immediate) return "周围文字有即时扣款提示「" + immediate + "」";
  if (dismissing.test(intent) || freeClaim.test(label) || planLabel.test(label) || begins(destination, navigation) || beginsEnglish(destination, navigationEnglish) ||
      utilities.test(destination) || orderDetails.test(destination) || availability.test(label) && methods.test(label) ||
      information.test(label.replace(/\s*\([^()]*\)$/, "")) ||
      /原路(?:退回|返还)/.test(label) ||
      /^(?:支付宝|微信支付|支付设置|back|return|checkout)$/.test(label) ||
      /^(?:支付|付款)\s*(?:前|后|时?\s*(?:遇到|有)(?:了)?\s*(?:问题|疑问))/.test(label)) return null;
  if (!dialog && (/\d\+?\s*(?:人|笔)(?:已)?(?:付款|支付)/.test(label) || role !== "button" && label.length > 45)) return null;
  if (immediate) return "周围文字有即时扣款提示「" + immediate + "」";
  if (role !== "link" && /^(?:立即)?开通(?:大|超级)?会员$/.test(label)) return "控件有付款动作「开通会员」";
  const movement = moneyAction(label);
  if (movement) return "控件有付款动作「" + movement + "」";
  if (role !== "link") {
    const details = label + " " + nearby;
    const costs = [label, ...nearby.split(/[。；;，！？]|,\s+/).filter(clause =>
      !/获赠|奖励|返还|可得|\b(?:earn|reward|receive)\b/.test(clause))];
    const usesCoins = costs.some(part => coin.test(part));
    const directlyBuys = purchase.test(label) && (membership.test(label) || costs.some(part => coinPayment.test(part)));
    if ((usesCoins || money.test(details)) && (consumes(label, nearby, usesCoins) || directlyBuys))
      return usesCoins ? "控件会消耗虚拟币或点数" : "控件有直接花钱的动作和金额";
  }
  return null;
}

export function credentialField(field: { type?: string; autocomplete?: string; label?: string; placeholder?: string }): boolean {
  const declared = `${field.type ?? ""} ${field.autocomplete ?? ""}`.toLowerCase().split(/\s+/);
  if (words("password|current-password|new-password|one-time-code|otp|sms-code|verification-code").some(word => declared.includes(word))) return true;
  return [field.label, field.placeholder].some(value => {
    const text = normalize(value ?? "");
    if (/优惠|折扣|促销|邀请|邀請|邮编|郵編|邮政|搜索|搜寻|\b(?:coupon|promo|voucher|invite|invitation|postal|zip|postcode|search)\b/.test(text)) return false;
    return /密码|密碼|验证码|驗證碼|校验码|校驗碼|认证码|認證碼|短信码|簡訊碼|动态码|動態碼|一次性(?:口令|代码|代碼)|\b(?:passwords?|passcode|otp)\b|\b(?:one[- ]time|verification|sms|text message|security|authentication|login|2fa|mfa)[ -](?:verification[ -])?(?:code|passcode|password)\b/.test(text);
  });
}

export function printableKey(value: string): boolean {
  const key = value.replace(/^(?:shift\+)+/i, "");
  return /^[^\p{C}]$/u.test(key) ||
    /^(?:Space(?:bar)?|Key[A-Z]|Digit\d|Numpad(?:\d|Add|Subtract|Multiply|Divide|Decimal)|Backquote|Minus|Equal|Bracket(?:Left|Right)|Backslash|Semicolon|Quote|Comma|Period|Slash)$/i.test(key);
}

export function pageState({ url, title, text, hasPassword }: { url: string; title: string; text: string; hasPassword?: boolean }): "ok" | "login" | "captcha" | "refused" {
  const path = new URL(url || "about:blank").pathname;
  const body = text.trim();
  const short = body.length <= 600;
  const heading = title.trim().split(/\s+[|·–—-]\s+/, 1)[0];
  const lead = body.split("\n", 1)[0];
  if (/\/challenge-platform(?:\/|$)/i.test(path) || short && (
    /^(?:安全验证|人机验证|访问验证|滑动验证|(?:滑块)?验证码(?:验证)?|captcha(?: verification)?|just a moment)[。.!！\s]*$/im.test(`${heading}\n${lead}`) ||
    /^(?:请(?:先)?完成(?:以下|安全|人机)验证|请(?:拖动|滑动).{0,16}滑块|(?:please )?verify (?:that )?you are (?:a )?human|checking your browser)/im.test(`${heading}\n${lead}`)
  )) return "captcha";
  const refusal = /^(?:access denied|request blocked|(?:HTTP\s*)?403(?:\s*(?:forbidden|错误))?|forbidden|网站拒绝访问|拒绝访问|访问被拒绝|请求被拦截|无权访问|sorry, you have been blocked)[。.!！\s]*$/i;
  if (refusal.test(heading) || short && refusal.test(lead)) return "refused";
  if (hasPassword || /(?:^|\/)(?:login|signin|sign-in|log-in)(?:[./]|$)/i.test(path) ||
      /^(?:请先|用户|账户|账号|扫码|重新|请)?登录(?:\s*[|·-].*)?$|^(?:sign in|log in)(?:\s*[|·-].*)?$/i.test(title.trim()) ||
      /请(?:先|重新)?登录后|登录已失效|登录已过期|请扫码登录|登录后继续|sign in to continue/i.test(text.slice(0, 1200))) return "login";
  return "ok";
}
