# PA 逐平台接入、规则与账号风险

## 逐平台总表

| 平台 | 官方能力优先（接口/提醒） | 低频读能拿到什么 | 条款对自动读取的态度 | 已知个人案例 | 残余风险 | 读默认及理由 | 写默认 | 不做 | 建议频率 |
|---|---|---|---|---|---|---|---|---|---|
| 小红书 | App 关注消息、账号 OAuth | 分享笔记；登录后可见的关注流待验，OAuth 仅开放基础资料 | 未查到通用协议原文；7 月公告转述将托管自动浏览列入治理 | 未查到 | 验证、限权、登录失效；托管定性不明 | 单篇开（通用禁令未核实）；托管式自动浏览关（公告转述） | 逐次确认 | 通用 | 每笔记或作者 12 小时，站点 6 次/日 |
| 哔哩哔哩 | 授权数据 API、稿件/直播预约 | 视频、专栏、空间与动态；授权账号稿件 | 禁止（开发者协议适用的数据、robots 所列路径）；一般网页未提 | 未查到 | 受限路径、登录失效、接口审核 | 开（普通可见页/已授权 API）；禁区关 | 逐次确认 | 通用 | 每 UP 主 6 小时，站点 12 次/日 |
| 微博 | 官方 CLI、特别关注 | 公开博文、评论、用户与关注关系；以 CLI 开通命令为准 | 禁止（未获许可的网页抓取）；允许（已授权 CLI） | 未查到 | 验证、暂停账号、积分消耗 | 网页关（协议及移动站 robots）；CLI 授权后开 | 逐次确认 | 通用 | 每账号或主题 6 小时，站点 12 次/日，受试用额度约束 |
| 知乎 | 数据开放平台及 OAuth、站内关注 | 问题、回答列表；授权创作、关注和收藏 | 禁止（未经授权网页抓取，主站 robots 有单一路径例外）；允许（官方 API） | 未查到 | 登录限制、会话失效、接口付费 | 网页关（协议及 robots）；API 授权后开 | 逐次确认 | 通用 | 每问题/收藏列表 12 小时，站点 8 次/日 |
| 抖音 | 开放平台授权数据、关注页 | 视频和作者页；授权后按权限读视频、互动指标；完整关注流 API 未查到 | 禁止（未获书面授权爬虫）；允许（授权 API） | 未查到 | 验证、功能限制或关号 | 网页关（协议 2.4）；API 授权后开 | 逐次确认 | 通用 | 每作者 12 小时，站点 6 次/日 |
| 微信公众号 | 订阅号消息、文章分享链接 | 可打开的文章正文；微信里的订阅流，Linux 网页可读范围待验 | 禁止（通过未授权工具自动读取微信软件或数据）；公开文章主机专项条款未查到 | 未查到 | 微信登录异常或限权；文章可能失效 | 登录读关（微信 8.2.1.6）；公开单篇开（通用禁令未查到） | 逐次确认（本场景只读） | 通用 | 每已知文章 24 小时，站点 6 次/日 |
| 豆瓣 | 想看/收藏、书影音和同城页 | 条目、评分、活动；本人书影音标记按可见范围 | 禁止（法律声明限制未经许可采集；robots 禁本人列表等路径） | 未查到 | 暂停账号、书面授权缺失 | 网页关（法律声明及 robots） | 逐次确认 | 通用 | 每条目 24 小时，站点 6 次/日 |
| 百度贴吧 | 关注的吧、客户端消息 | 吧首页、帖子和楼层、本人可见的站内消息 | 未查到（贴吧网页针对自动读的明确条款） | 未查到 | 网页需登录、部分楼层不可见、会话失效 | 开；未查到一般性禁令 | 逐次确认 | 通用 | 每吧或帖子 12 小时，站点 8 次/日 |
| 淘宝 | 官方收藏、发货/订单通知 | 商品与当前报价；本人订单状态、物流，按登录页可见范围 | 禁止（淘宝网《法律声明》限制未经许可的第三方智能体和自动化） | 未查到 | 验证、限权、关单；报价随地区和优惠变化 | 网页关（《法律声明》） | 逐次确认 | 通用 | 每商品/订单 12 小时，站点 8 次/日 |
| 天猫 | 店铺关注、发货/订单通知 | 商品与当前报价；本人订单和物流 | 禁止（天猫《法律声明》限制未经许可的第三方智能体和自动化） | 未查到 | 验证、关单、条件价差 | 网页关（《天猫法律声明》） | 逐次确认 | 通用 | 每商品/订单 12 小时，站点 8 次/日 |
| 闲鱼 | 官方搜索、交易端 | 商品标题、描述、标价；本人订单状态，具体网页入口待验 | 禁止（第三方智能体未经书面许可及评估访问） | 未查到 | 验证、强退、技术限制 | 网页关（《闲鱼社区法律声明》） | 逐次确认 | 通用 | 每商品 12 小时，站点 6 次/日 |
| 京东 | 自动价保、订单自助、京东 AI 购 | 商品与现价、本人订单、物流、价保状态 | 禁止（未经授权以第三方工具登录或使用；恶意程序秘密取数） | 未查到 | 验证、登录失效、违规交易可关单 | 网页 Agent 关（用户协议）；官方订单入口和价保开 | 逐次确认 | 通用 | 每商品/订单 12 小时，站点 8 次/日 |
| 拼多多 | App/微信小程序订单、多多进宝 | 推广商品；原生端的本人订单、物流、售后状态 | 未提（已查消费者协议有数据权利和违约条款）；专项规定未查到 | 未查到 | 验证、会话失效、网页功能不足 | 开；已查条款未明文禁止正常低频读，网页按可见内容 | 逐次确认 | 通用 | 每订单/商品 12 小时，站点 6 次/日 |
| 美团 | 小团、原生交易及订单通知 | 店铺、团购信息；本人订单/券在官方端，网页范围待验 | 禁止（已查平台协议限制未经许可用非认可程序抓取） | 未查到 | 验证、限权、客户端和网页能力差异 | 网页关（平台协议）；官方能力开 | 逐次确认 | 通用 | 每商户/订单 12 小时，站点 6 次/日 |
| 大众点评 | 商户页、团购券、站内消息 | 店铺、评分、点评、本人团购券状态 | 禁止（已查平台协议限制未经书面许可用程序抓取；robots 有路径限制） | 未查到 | 暂停服务、条款违约、券状态变化 | 网页关（平台协议）；官方能力开 | 逐次确认 | 通用 | 每商户 24 小时，站点 6 次/日 |
| 饿了么（淘宝闪购） | 淘宝闪购官方订单、商家 API | 附近菜单、订单和配送状态主要在原生端；网页入口待验 | 禁止（淘宝闪购《法律声明》限制未经许可的第三方智能体和自动化）；饿了么旧域专项条款未查到 | 未查到 | 会话失效、验证、旧域不稳定 | 淘宝闪购网页关（法律声明）；饿了么旧域开（专项条款未查到，入口待验） | 逐次确认 | 通用 | 每活跃订单 4 小时，站点 6 次/日 |
| 携程 | 官方机酒搜索、订单；Trip.com 价格提醒按地区 | 机酒报价、预订条件、本人订单；子域分别核对 | 禁止（主站 robots 所列路径）；现行协议限制商业采集；2026-12-12 起禁止未获准 Agent 访问 | 未查到 | 地区价差、限权、改退与身份信息 | 可见且无禁令的页面现开；禁区关，2026-12-12 起未获准网页 Agent 关 | 逐次确认 | 通用；铁路抢票 | 每路线/酒店 12 小时，站点 6 次/日 |
| 去哪儿 | 机票邮件/短信提醒、航线数据平台 | 机酒搜索、报价与网页可见的本人订单 | 未查到（个人低频自动读的专项条款） | 未查到 | 验证、账号中止、报价变动 | 开；未查到明文禁令 | 逐次确认 | 通用；铁路抢票 | 每路线/酒店 12 小时，站点 6 次/日 |
| 飞猪 | 飞猪 AI 搜索、官方机酒预订 | 机酒景点和部分报价，跳商品页核价；本人订单按可见范围 | 允许（授权 AI 接口）；禁止（未经许可用自动程序获取网页内容） | 未查到 | 报价时效、权限与会话失效 | 网页关（飞猪法律声明）；授权接口开 | 逐次确认 | 通用；铁路抢票 | 每路线/酒店 12 小时，站点 6 次/日 |
| 12306 | 官方余票页、官方候补和通知 | 公开车次、席别和余票；登录后本人订单、候补状态 | 禁止（非认可机器人访问、登录，含公开站点） | 未查到 | 限流、验证、购票受限 | 网页自动读关（服务条款）；官方查询和候补通知开 | 逐次确认；候补预付及购票支付本人完成 | 通用；抢票 | 官方候补零轮询；启用一般读取时，每查询 24 小时，站点 4 次/日 |
| 滴滴 | 官方出行端、企业开放平台 | 本人行程、订单和费用以原生端为主；公开服务信息 | 未查到（乘客低频读专条） | 未查到 | 行程隐私、网页登录覆盖待验 | 开；未查到明文禁令，原生入口优先 | 逐次确认 | 通用 | 按需；每历史订单 24 小时，站点 4 次/日 |
| 高德 | 地图 API、官方打车 Skill | 地点、路线、报价及获授权的本人打车订单 | 允许（授权 API/Skill）；禁止（开放平台相关数据的未授权采集） | 未查到 | 地址及行程隐私、接口配额 | 授权接口开；受禁路径关 | 逐次确认 | 通用 | 路线/订单按需；重复盯梢 24 小时，站点 6 次/日 |
| 菜鸟 | App 到站提醒、官方快递平台 | 本人包裹轨迹、到站状态；取件信息按官方端可见范围 | 未查到（个人自动读取专项条款） | 未查到 | 运单、取件信息隐私；网页登录覆盖待验 | 开；未查到明文禁令，通知优先 | 逐次确认 | 通用 | 每运单 12 小时，站点 6 次/日 |
| 顺丰 | 官网查件、官方客户接口 | 本人运单轨迹、签收状态，须满足查件验证 | 未查到（个人自动读取专项条款） | 未查到 | 验证、运单与联系信息暴露 | 开；未查到明文禁令，遇验证停 | 逐次确认 | 通用 | 每运单 12 小时，站点 6 次/日 |
| X | X API、发帖铃铛、站内/邮件通知 | 公开帖、近期搜索；符合资格的本人帖、书签、列表等 | 禁止（网站未经书面同意抓取、robots 通配组全站）；允许（授权 API） | 未查到 | 暂停账号、授权过期、计费 | 网页关（ToS 及 robots）；API 授权后开 | 逐次确认 | 通用 | 每账号或主题 6 小时，站点 12 次/日 |
| Reddit | 原生通知、获批开发者入口 | 公开社区帖子和评论；账户数据随批准用途 | 禁止（未经书面同意 scraping）；允许（获批接口） | 未查到 | 限权、接口迁移、调用配额 | 网页关（用户协议）；获批入口开 | 逐次确认 | 通用 | 每社区或帖子 12 小时，站点 8 次/日 |
| YouTube | 订阅铃铛、Data API | 频道、视频标题、简介；本人可授权的订阅等 | 禁止（一般网页自动访问）；允许（官方 API 权限内） | 未查到 | 验证、配额、部分内容需账号权限 | 网页关（ToS）；API 授权后开 | 逐次确认 | 通用 | 每频道 6 小时，站点 12 次/日 |
| LinkedIn | 职位提醒、OIDC | 公开职位、公司页；登录后本人可见内容；OIDC 只涵盖身份资料 | 禁止（协议禁止抓取/自动访问，robots 通配组全站） | 未查到 | 限权或停号、个人资料与求职记录隐私 | 网页关（协议及 robots）；职位提醒开 | 逐次确认 | 通用 | 每职位 24 小时，站点 6 次/日 |
| Amazon | 官方购物提醒（看地区）、Creators API | 商品描述、价格；登录后本人订单和物流 | 禁止（未经许可用机器人收集数据；robots 禁部分账号路径） | 未查到 | 验证、条款违约，订单隐私；平台曾争议第三方 Agent 访问 | 网页关（许可条款及 robots）；官方提醒开 | 逐次确认 | 通用 | 每商品或订单 12 小时，站点 8 次/日 |
| 小宇宙 / 播客 | 小宇宙订阅、出版方 RSS | 节目名、简介、单集列表；本人订阅的网页入口待验 | 允许（出版方分发 RSS）；小宇宙网页专项条款未查到 | 未查到 | 登录失效，网页订阅列表可能不可用 | 开；优先使用发布方 RSS | 逐次确认 | 通用 | 每节目 12 小时，同站 8 次/日 |
| GitHub | Watch/Releases、REST API | 公共仓库、版本、Issue；授权后的本人可见仓库与通知 | 允许（API 配额及条款内）；网页禁部分路径和用途 | 未查到 | API 限流、授权失效、私库数据暴露 | 官方 API 开；robots 禁区关 | 逐次确认 | 通用 | 每仓库 6 小时，站点 12 次/日 |
| 什么值得买 | RSS、官方降价提醒 | 好价标题、链接、价格，登录后个人关注的网页覆盖待验 | 允许（官方 RSS）；一般网页专项条款未查到 | 未查到 | 商品价时效、网页会话失效 | 开；官方 RSS 优先 | 逐次确认 | 通用 | 每订阅 6 小时，站点 12 次/日 |
| 大麦 | 项目页、开售提醒（有则用） | 演出、场次、票档；本人订单以官方端为准 | 禁止（用户协议列自动程序接入） | 未查到 | 验证、限权、票档和库存瞬变 | 网页关（用户协议）；项目提醒开 | 逐次确认 | 通用；抢票 | 每项目 24 小时，站点 4 次/日 |
| 猫眼 | 项目页、想看、项目提醒（有则用） | 电影、影院、场次和票价；本人订单网页覆盖待验 | 未查到（个人低频自动读的专项条款） | 未查到 | 登录失效、场次价格变动 | 开；未查到明文禁令 | 逐次确认 | 通用；抢票 | 每项目 24 小时，站点 4 次/日 |
| 医院挂号类 | 医院/卫健委官方预约、就诊通知 | 公开科室和排班；本人预约状态以当地入口为准 | 未查到统一条款；按医院或地区条款和 robots 判定 | 未查到 | 医疗隐私、实名验证、会话失效 | 当地条款有明文禁令则关，其余开 | 逐次确认；实名和支付本人完成 | 通用；抢号 | 每公开排班 24 小时，同院站点 4 次/日 |

### 默认值与频率

- **读开关。** 用户选定平台和盯梢对象后，PA 可用本人登录态做低频单账号读取。按平台、主机名和入口配置。协议、公告原文或对应主机 robots 明文禁止的入口，建议默认关。第一次打开时展示条款名、要点、日期和原文链接，由用户自行决定。没有查到明文禁令的入口建议默认开。官方接口按授权范围使用，收费接口按用户选定的服务与预算启用。有可用的官方提醒就用提醒。开关只控制 PA 行为，平台禁令和账户风险仍适用。 [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html)
- **写默认。** 用户发起的单次操作，在界面有入口且操作可执行时，由 PA 先展示对象、内容、金额与后果，用户逐次确认后才提交。按平台条款执行。用户自行付款。公众号读文场景没有待提交操作。
- **通用不做。** 绕过验证码、风控或反爬识别，批量操作和刷量，代付款，自动发布和自动互动，抢票抢号。遇验证码、登录失效或风控提示立即停并交给用户。
- **频率。** 未查到适用于这里的通用官方频率数字，各行的时间及次数均按“无官方数字，取人工使用量级”给出，目的是压低负载，贴近人工使用频率。站点每天总量按单账号计，包含所有目标的主动页面读取、翻页、API 请求及重试。已有官方限制取更严者。官方提醒或推送能覆盖的事项默认零轮询。只查询已选目标，不做全站扫描。
- **失败退避。** 普通暂时性网络错误至少等 2 小时重试一次，仍失败则暂停至次日。遇明确限流按官方要求或响应中的等待时间，未给出时至少暂停 24 小时。任何验证、登录失效或风控提示直接走人工接管，不自动重试。

**证据口径。** 来源访问日期为 **2026-11-29**，包括末尾复核。本次使用公开资料，无账号登录、浏览器实测或收费 API 调用。文中按官方页面、协议、厂商披露、第三方观察及裁判证据注明来源。登录后读取项是账号界面和权限所能支持的内容范围，文档不足的入口标记待验。个人案例栏仅指因本人单账号低频自动读取而处罚的公开先例。商业采集、托管发布和第三方产品冲突分别见正文。日期、时长、价格等查不到的项均标“未查到”。

## 可替代轮询的官方提醒

| 需求 | 官方功能 | 能覆盖什么 | 条件或费用 |
|---|---|---|---|
| B 站稿件和直播 | UP 主稿件预约、直播预约 | 发布或开播提醒 | 由创作者开启，用户在站内预约。 [稿件](https://www.bilibili.com/read/cv10555126/) · [直播](https://www.bilibili.com/opus/703822776312528932) |
| 社交账号更新 | 小红书关注消息、微博特别关注、知乎站内关注、X 发帖铃铛 | 关注对象的站内动态或可用的推送，按账号设置 | 关注功能与推送覆盖随平台而异。 [小红书](https://pages.xiaohongshu.com/activity/deeplink) · [微博客服](https://kefu.weibo.com/faqclassifylist?id=2793) · [知乎](https://developer.zhihu.com/docs?key=user_contents) · [X](https://help.x.com/en/managing-your-account/notifications-on-mobile-devices) |
| 微信文章 | 微信订阅号消息 | 已关注公众号的更新入口 | 个人微信账号内可用。 [腾讯公众号](https://www.tencent.com/zh-cn/products/official-accounts/) · [订阅号入口说明](https://oper.my-qcloud.com/readtemplate?lang=zh_CN&s=privacy_220112&t=weixin_agreement) |
| 商品降价 | 什么值得买降价提醒、好价 RSS | 已订阅商品或频道更新 | 覆盖按提醒或频道配置。淘宝/天猫全量商品的通用降价订阅未查到。 [降价提醒](https://m.smzdm.com/html/price_reminder/) · [RSS](https://www.smzdm.com/dingyue) |
| 京东买后降价 | 30 天自动价保、普通价保 | 合资格订单降价退差或申请价保 | 个人消费者按商品标识享受，帮助未列单独服务费。因支付方式产生的优惠按规则排除。 [自动价保](https://help.jd.com/user/issue/292-4272.html) · [普通价保](https://help.jd.com/user/issue/291-4537.html) |
| 机票降价 | 去哪儿机票信息预约、Trip.com 价格追踪 | 去哪儿邮件/短信、Trip.com App 价格提醒 | 去哪儿依据已公开协议，当前页面可用性未实测。Trip.com 依地区版本，携程国内通用现行入口未查到。 [去哪儿](https://user.qunar.com/rules_sub.html) · [Trip.com](https://hk.trip.com/guide/info/%E6%A9%9F%E7%A5%A8%E5%83%B9%E6%A0%BC%E8%BF%BD%E8%B9%A4.html) |
| 火车余票 | 12306 官方候补 | 候补兑现及结果通知 | 实名个人可用，先预付票款，候补无额外手续费。 [中国铁路候补指南](https://www.beijing.gov.cn/fuwu/bmfw/sy/jrts/202604/t20260430_4629701.html) |
| 交易和快递 | 淘宝发货提醒、菜鸟到站通知 | 发货或包裹到站，按原生通知覆盖 | 个人关联对应订单或包裹。 [淘宝通知模板](https://developer.alibaba.com/docs/doc.htm?articleId=101163&docType=1&treeId=1) · [菜鸟 App](https://www.cainiao.com/technology-cainiao-app.html?from=subHeaderClick) |
| 视频、播客和软件版本 | YouTube 订阅铃铛、小宇宙订阅/出版方 RSS、GitHub Watch/Releases | 频道、单集和软件版本更新 | 按通知设置与发布方更新。 [YouTube](https://support.google.com/youtube/answer/3382248) · [小宇宙节目页](https://www.xiaoyuzhoufm.com/podcast/6317fcc1e50e37575adb1e27) · [播客 RSS](https://podcasters.apple.com/zh-cn/support/5108-how-apple-podcasts-distributes-your-shows-to-listeners) · [GitHub](https://docs.github.com/en/subscriptions-and-notifications/get-started/configuring-notifications) |
| 社区和职位 | Reddit 站内通知、LinkedIn 职位提醒 | 站内通知、职位邮件/推送 | Reddit 官方公告自 2026-11-13 停止支持 RSS。 [Reddit 通知](https://support.reddithelp.com/hc/en-us/articles/360043034552-How-do-I-opt-in-or-out-of-notifications) · [Reddit 公告](https://www.reddit.com/r/modnews/comments/1wubgvt/continuing_our_infrastructure_updates_whats/) · [LinkedIn](https://www.linkedin.com/help/billing/answer/a511279) |

## 国内重点平台

### 1. 小红书

- **官方 API。** 开放账号 OAuth 已开放基础资料，含昵称、头像等。应用需提交主体和应用信息，官方文档称通常 1–3 个工作日审核。关注和发布等权限的文档标为规划中。小程序和电商开放平台服务不同场景。普通个人可用的笔记搜索、关注流 API、账号开放平台的个人主体门槛及价格未查到。 [接入指南](https://openaccount.xiaohongshu.com/docs/quick-start) · [OAuth 权限](https://openaccount.xiaohongshu.com/docs/scope) · [电商开放平台](https://open.xiaohongshu.com/document/developer/file/43) · [小程序平台](https://miniapp.xiaohongshu.com/)
- **公开入口、提醒、网页。** 优先用 App 的关注消息，或读用户提供的单篇分享链接。匿名访问探索页时，本次公开抓取工具被转到登录页。国内网页的通用登录方式、全量匿名可见性、公开 RSS/站点地图未查到。OAuth 的网页扫码文档适用于第三方应用授权。 [探索页](https://www.xiaohongshu.com/explore) · [官方页面索引（关注消息）](https://pages.xiaohongshu.com/activity/deeplink) · [OAuth 接入](https://openaccount.xiaohongshu.com/docs/quick-start)
- **规则。** 《小红书用户服务协议》官方地址可定位，国内现行全文及具体生效日期的一手核验未完成。《小工具》协议第 5.1 条仅适用于小工具，禁止未经授权抓取其他平台或内容，日期未查到。主站 robots 原文未取到。 [用户协议原址](https://agree.xiaohongshu.com/h5/terms/ZXXY20220331001/-1) · [小工具协议](https://agree.xiaohongshu.com/h5/terms/ZXXY20260630004/-1) · [robots](https://www.xiaohongshu.com/robots.txt)
- **已知案例。** 薯管家公告的原帖未查到。第三方转述称，2026-03-10 公告将封禁直接用 AI 托管注册、发布或互动的账号，以及公开笔记全部由 AI 托管代发的账号。2026-07-17 公告的公开转述把自动浏览列入托管治理场景。平台自报近期处置 42 万个违规账号，通报个案涉及自动发布。网信部门另确认曾指导小红书开展 AI 滥用治理。小红书 2026-10-30 的商业治理公告涉及企业号及 KOS 账号。未查到仅因个人单账号辅助读笔记而处罚的一手个案。 [3 月公告转述](https://finance.sina.com.cn/wm/2026-03-10/doc-inhqpaer6265457.shtml) · [7 月报道](https://weibo.com/2/detail/5321739634475931) · [网信办通报](https://www.cac.gov.cn/2026-07/08/c_1785254413025115.htm) · [小红书商业治理公告索引](https://ad.xiaohongshu.com/next_help/docs/69c1a398db68750fe77e40c026386649)

### 2. 哔哩哔哩

- **官方 API。** 开放平台有用户授权后的用户和稿件数据，按应用、权限审核。直播开放平台另有自然人实名申请表，可接授权直播间能力。通用开放平台列了公司资料，个人普通授权数据应用的实操门槛、统一调用价格、任意 UP 主动态订阅接口未查到。 [开放平台文档](https://open.bilibili.com/doc) · [开放平台隐私政策](https://open.bilibili.com/agreement/privacy-policy) · [个人直播开发者申请](https://open-live.bilibili.com/open-register-form/personal)
- **公开入口、提醒、网页。** 公开稿件、专栏、空间可从官方链接阅读，稿件或直播有创作者开启的**预约提醒**，站内动态、私信或 App 推送随产品而异。网页账号登录入口可用；本次未实测登录流程。官方通用 RSS 未查到。 [网页账号入口](https://passport.bilibili.com/) · [稿件预约](https://www.bilibili.com/read/cv10555126/) · [直播预约](https://www.bilibili.com/opus/703822776312528932)
- **规则。** 《弹幕网用户使用协议》4.2.10 禁止干扰服务。用户协议版本日期未查到。《哔哩哔哩直播服务协议》2025-05-01 生效，禁止用自动程序取得虚拟增值服务，适用相应业务。《开放平台开发者服务协议》限制未经书面同意用自动程序获取该服务及相关数据，生效日未查到。主站 robots 通配组禁媒体列表详情、首页文件及所列语言路径。个人低频辅助读处罚未查到。 [用户协议](https://www.bilibili.com/opus/720866757074485248) · [开发者协议](https://open.bilibili.com/agreement/developer-service) · [直播服务协议](https://live.bilibili.com/p/html/live-app-help/index.html) · [robots 原文](https://www.bilibili.com/robots.txt)

### 3. 微博

- **官方接口。** 官方 Weibo CLI 明示可供用户授权的 Agent 调用。手册列出的个人接入要求是微博客户端扫码扫脸完成开发者认证，再领 7 天试用或购买积分。每个个人账号只可免费试用一次，7 天内限白名单，读通常每接口 5 次、写通常 3 次。正式积分包 ¥69 起、365 天有效，按接口扣费。可读博文、评论、用户资料及部分关注关系，按当前命令与账户权益。授权走 OAuth，与网页登录会话分开。 [官方 CLI](https://open.weibo.com/cli) · [使用手册](https://open.weibo.com/cli/quickstart)
- **公开入口、提醒、网页。** 单条公开微博、官方账号公告页可作入口，访客有时会遇到登录页。优先用**特别关注及消息提醒**。微博客服提供网页版与账号登录帮助。统一 RSS 和匿名搜索完整性未查到。 [开放平台官方微博](https://www.weibo.com/openapi) · [微博客服](https://kefu.weibo.com/faqclassifylist?id=2793) · [账号安全帮助](https://kefu.weibo.com/faqclassifylist?id=2188)
- **规则。** 《微博服务使用协议》1.3.2、4.5、4.5.1 禁止未经事先书面许可自动化抓取及互动。现行生效日期未查到。本次裸域取页失败，带 www 的官方同页可打开并核对。官方 CLI 的授权和额度按其手册执行。主站 robots 原文未取到。移动站 robots 通配组禁止全站，并列间隔和内容使用信号。 [移动站 robots 原文](https://m.weibo.cn/robots.txt) · [用户协议](https://www.weibo.com/signup/v5/protocol) · [社区公约](https://service.account.weibo.com/h5/roles/gongyue) · [robots](https://weibo.com/robots.txt)
- **已知案例。** 商业案中，法院认定批量取得、存储并售卖微博数据构成不正当竞争，二审维持约 2050 万元赔偿。个人单账号低频浏览处罚未查到。 [广东高院通报](https://www.gdcourts.gov.cn/xwzx/fayuanxinmeiti/content/mpost_1733943.html) · [广东高院典型案例](https://img.chinacourt.org/mup/uploadfile/2024/06/12/15/8855018159d9061f9e477527cde1f572.pdf)

### 4. 知乎

- **官方 API。** 官方称数据开放平台面向所有用户，个人中心可创建调用凭证。含问题回答等公开数据，以及 OAuth 授权的创作、关注、收藏。开通面向普通个人。每日限时免费额度按接口/额度组计算，北京时间 00:00 重置。超额后按成功调用数计费，关注列表、收藏及本人创作全文 ¥10/千次，知乎搜索和问题回答 ¥20/千次。OAuth 应用的具体审核门槛未查到。 [开放说明](https://developer.zhihu.com/docs?key=question_answers) · [用户内容 API](https://developer.zhihu.com/docs?key=user_contents) · [计费](https://developer.zhihu.com/docs?key=billing_price)
- **公开入口、提醒、网页。** 公开问题或专栏文章可用链接打开，匿名全文可见性因页面而异。优先用站内关注与通知。网页有登录入口，本次未核实扫码/SMS 选择。协议曾提及站外 RSS 引用，当前站方供给的通用 RSS 未查到。 [知乎协议](https://www.zhihu.com/term/zhihu-terms) · [旧协议页](https://www.zhihu.com/plainterms) · [登录页](https://www.zhihu.com/signin)
- **规则。** 《知乎协议》使用规则第 9 项、知识产权第 10 项禁止未经授权自动接入并采集或抓取内容，保留法律例外。2025-03-20 更新，2025-03-25 生效。主站 robots 通配组禁止全站，惟 /tardis/jm 例外。个人低频辅助读处罚未查到。 [知乎协议](https://www.zhihu.com/term/zhihu-terms) · [robots 原文](https://www.zhihu.com/robots.txt)

### 5. 抖音

- **官方 API。** 抖音开放平台区分开发者类型，普通开发者审核后可申请基础能力，授权账号视频等接口要单独开通，企业号及生活服务有额外门槛。开发者协议列个人、法人和其他组织，具体应用类型的个人权限与各接口价格未查到统一口径，开放平台另有付费服务规则。未查到可读取本人完整关注流的开放权限。 [类型与权限](https://open.douyin.com/platform/resource/docs/accession-guide/type-and-permission/) · [开发者协议](https://open.douyin.com/platform/resource/docs/operation-standard/agreement-protocol) · [付费服务规范](https://open.douyin.com/platform/resource/docs/operation-standard/paid-services/)
- **公开入口、提醒、网页。** 视频分享页、官网及站点地图可定位公开内容。关注页属于站内入口；通用 RSS 和官方给出的网页会话时长未查到。公开页面有时只返回页面外壳，匿名全文及互动权限未实测。 [网站入口](https://www.douyin.com/) · [站点地图入口见 robots](https://www.douyin.com/robots.txt)
- **规则。** 《抖音用户服务协议》2.4、5.1、5.3 禁止未经许可爬虫和自动接入采集，7.1 列出限权或关号。2026-02-13 更新，2026-02-20 生效。主站 robots 原文列具名组和站点地图，未见通配组。 [用户协议](https://www.douyin.com/draft/douyin_agreement/douyin_agreement_user.html?id=6773906068725565448) · [robots 原文](https://www.douyin.com/robots.txt)
- **已知案例。** 北京知识产权法院典型案例披露商业平台批量搬用抖音短视频被认定不正当竞争。个人单账号低频读处罚未查到。 [法院案例政府转载](https://www.nq.gov.cn/nqzd/nqzwgk/xzql/fbzdjzzf/202409/25d826bfdaeb47019d6da00c5ed3b0f1.shtml)

### 6. 微信公众号（读文章）

- **官方 API。** 个人可注册订阅号用于发布。公众平台开发接口面向运营者管理获授权的公众号及其发布记录。普通读者可凭本人账号调取任意公众号文章、订阅列表或历史文章的官方 API，以及相应资质和价格未查到。 [腾讯公众号产品说明](https://www.tencent.com/zh-cn/products/official-accounts/) · [公众号开发者文档入口](https://developers.weixin.qq.com/doc/offiaccount/Getting_Started/Overview.html) · [发布记录文档入口](https://developers.weixin.qq.com/doc/offiaccount/Publish/Get_publication_records.html)
- **公开入口、提醒、网页。** 用户可提供可在浏览器打开的单篇分享链接。优先在微信关注公众号，用**订阅号消息**收取更新。公众平台 Web 是运营入口。微信协议 2.2.1 列明网页版扫码。普通读者在浏览器登录后读取完整订阅流、官方 RSS 及站点地图未查到。 [腾讯产品说明](https://www.tencent.com/zh-cn/products/official-accounts/) · [微信协议 2.2.1](https://oper.my-qcloud.com/cgi-bin/readtemplate?lang=zh_CN&s=default&t=weixin_agreement) · [微信隐私保护指引，订阅号消息](https://oper.my-qcloud.com/readtemplate?lang=zh_CN&s=privacy_220112&t=weixin_agreement)
- **规则。** 《腾讯微信软件许可及服务协议》8.2.1.6 禁止用未经腾讯开发或授权的第三方工具登录、使用或自动读取软件及数据。生效日未查到。公众平台协议原址及文章主机 robots 原文未取到。 [腾讯微信协议](https://oper.my-qcloud.com/cgi-bin/readtemplate?lang=zh_CN&s=default&t=weixin_agreement) · [微信公众平台服务协议](https://mp.weixin.qq.com/cgi-bin/readtemplate?t=home/agreement_tmpl) · [robots](https://mp.weixin.qq.com/robots.txt)
- **已知案例。** 第三方报道曾记录 2025 年豆包手机预览版操作微信时出现登录异常。针对个人低频自动读取公众号文章或订阅流的公开处罚未查到。 [南方网报道](https://news.southcn.com/node_64549305f1/088c1976dd.shtml) · [腾讯微信协议](https://oper.my-qcloud.com/cgi-bin/readtemplate?lang=zh_CN&s=default&t=weixin_agreement)

### 7. 豆瓣

- **官方 API。** 未查到现行可申请的个人书影音、条目评分或小组数据 API，企业门槛和报价未查到。豆瓣法律声明提供内容授权联系渠道。 [豆瓣法律声明](https://www.douban.com/about/legal)
- **公开入口、提醒、网页。** 可从书影音条目、豆瓣同城和公开小组页面查找；主站原文公布两个站点地图。优先用豆瓣站内想看、收藏及活动入口。当前通用官方 RSS、想看状态变化推送覆盖范围未查到。协议写明网页账户可用注册邮箱或手机加密码，另有平台支持的第三方登录。 [豆瓣电影](https://movie.douban.com/) · [同城帮助](https://help.douban.com/?app=event) · [使用协议 3–4](https://www.douban.com/about/agreement) · [robots 原文](https://www.douban.com/robots.txt)
- **规则。** 《豆瓣使用协议》3.1 对疑似程序或恶意操作可暂停、终止账号，4.4 涉连续六个月不使用时的账号处理。《法律声明》二.2 禁止未经书面许可使用站内内容，列及可能损害豆瓣权益的采集。使用协议于 2025-05-27 公布，法律声明现行版本日期未查到。主站 robots 通配组禁搜索、部分站内路径和用户收藏/想看/全部/在看列表，允许广告声明路径；子域规则独立。 [使用协议](https://www.douban.com/about/agreement) · [法律声明](https://www.douban.com/about/legal) · [robots 原文](https://www.douban.com/robots.txt)
- **已知案例。** 个人单账号辅助读处罚未查到。 [豆瓣使用协议](https://www.douban.com/about/agreement) · [豆瓣法律声明](https://www.douban.com/about/legal)

### 8. 百度贴吧

- **官方 API。** 未查到普通个人能用的现行贴吧读帖、关注列表、回帖 API、资质或价格。百度其他开放平台的范围须按业务单独核对。 [百度贴吧](https://tieba.baidu.com/) · [贴吧帮助](https://static.tieba.baidu.com/tb/zt/bzxy/index.html)
- **公开入口、提醒、网页。** 优先用公开单帖、对应吧首页及客户端关注和站内互动消息，官方邮件/RSS 未查到。网页版可从官方入口进入，统一的网页登录方式和现行操作范围未实测。 [贴吧入口](https://tieba.baidu.com/) · [百度发布的客户端](https://apps.apple.com/cn/app/id477927812)
- **规则。** 《客户端百度贴吧协议》8.4 约束复制转发贴吧内容，1.3 写明发帖与删帖可能同步至百度 App。生效日、适用网页 PA 的专门自动化条款及贴吧主机 robots 原文未查到。个人低频使用处罚个案未查到。 [客户端协议](https://c.tieba.baidu.com/tb/eula.html) · [贴吧隐私政策](https://tieba.baidu.com/tb/mobile/wisemainstatic/secretright.html?noshare=1&page=page1) · [robots](https://tieba.baidu.com/robots.txt)

### 9. 淘宝 / 天猫 / 闲鱼

- **官方 API。** 淘宝开放平台支持用绑定实名支付宝的淘宝账号注册开发者，实际商品、订单等接口按应用类目、商家授权及审核。淘宝/天猫商家自研入口面向商家。闲鱼有小程序和合作方接口。普通买家个人订单导出 API、闲鱼任意商品 API 和通用价格未查到。 [淘宝开发者常见问题](https://developer.alibaba.com/docs/doc.htm?articleId=101163&docType=1&treeId=1) · [淘宝授权](https://developer.alibaba.com/docs/doc.htm?articleId=102635&docType=1&treeId=1) · [商家自研](https://developer.alibaba.com/docs/doc.htm?articleId=118482&docType=1&treeId=726) · [闲鱼小程序](https://open.goofish.com/doc/)
- **公开入口、提醒、网页。** 淘宝协议列明网页或客户端可搜索、收藏、关注店铺、加购物车及交易。优先用**收藏、订单/发货通知**。淘宝全量商品降价订阅的现行官方说明未查到。闲鱼首页及搜索是网页入口，所查页面可定位账户与商品入口，未实测网页全量下单能力及三站匿名价格可见性。淘宝开发者入驻文档列扫码及账号登录，适用其开发者流程。 [淘宝协议 4.1–4.2](https://terms.goofish.com/legal-agreement/terms/TD/TD201609301342_19559.html) · [通知模板](https://developer.alibaba.com/docs/doc.htm?articleId=101163&docType=1&treeId=1) · [淘宝接入登录](https://developer.alibaba.com/docs/doc.htm?articleId=101564&docType=1&treeId=478) · [闲鱼官网](https://www.goofish.com/)
- **规则。** 《淘宝平台服务协议》4.2 要求真实消费需求。淘宝网《法律声明》2026-10-19 生效，《天猫法律声明》《闲鱼社区法律声明》2026-10-07 生效。三份声明均禁止未获书面许可且未完成评估的第三方智能体或自动程序访问、操作，包括搜索和浏览。闲鱼通配组禁找回账号、选账号及 playground。淘宝、天猫主站 robots 原文未取到。 [淘宝协议](https://terms.goofish.com/legal-agreement/terms/TD/TD201609301342_19559.html) · [淘宝法律声明](https://terms.alicdn.com/legal-agreement/terms/c_platform_service_agreement/20250822113153903/20250822113153903.html) · [天猫法律声明](https://terms.alicdn.com/legal-agreement/terms/suit_bu1_tmall/suit_bu1_tmall201801121425_43176.html) · [闲鱼社区协议](https://terms.alicdn.com/legal-agreement/terms/suit_bu1_other/suit_bu1_other201708081618_51146.html) · [闲鱼法律声明](https://terms.alicdn.com/legal-agreement/terms/suit_bu1_taobao/suit_bu1_taobao202103061039_91765.html) · [淘宝 robots](https://www.taobao.com/robots.txt) · [天猫 robots](https://www.tmall.com/robots.txt) · [闲鱼 robots 原文](https://www.goofish.com/robots.txt)
- **已知案例。** 第三方报道记录豆包手机助手预览版在淘宝、闲鱼出现验证、闪退或退出；三站对本人低频 PA 的公开处罚未查到。 [南方网报道](https://news.southcn.com/node_64549305f1/088c1976dd.shtml) · [闲鱼法律声明](https://terms.alicdn.com/legal-agreement/terms/suit_bu1_taobao/suit_bu1_taobao202103061039_91765.html)

### 10. 京东

- **官方 API。** 宙斯公告称 2026-07-01 并入京东商家开放平台，仅企业账号能新建应用，个人仅维护存量。京东联盟另有个人类型，接口面向获准推广业务，部分验证要求网站备案。个人买家订单 API 和统一价格未查到。 [宙斯迁移公告](https://jos.jd.com/doc/channel.htm?id=994) · [京东联盟](https://jos.jd.com/jdunion)
- **公开入口、提醒、网页。** 商品网页可按链接打开；官方帮助确认电脑端可进我的京东、订单服务及价保。网页公开登录表列扫码与账户登录。个人买家购买带标识的自营商品可用 **30 天自动价保**，个人买家直接享受，帮助未列单独服务费。通常涵盖签收前及签收后 30 天，厂商或供应商发货按下单后 30 天。价差可能以款项、京券或京豆退还。一般价保按订单标识手动申请。京东也提供官方 AI 购，厂商协议列选品、比价、订单查询和下单。通用售前降价推送和 RSS 未查到。 [京东 AI 购协议](https://joyai-user-protocol-pro.pf.jd.com/) · [京东登录页](https://passport.jd.com/new/login.aspx) · [订单自助服务](https://help.jd.com/user/service.html) · [自动价保](https://help.jd.com/user/issue/292-4272.html) · [普通价保](https://help.jd.com/user/issue/291-4537.html)
- **规则。** 《京东用户服务协议》2026-01-20 生效，第六节（四）第 6 项禁止未获授权的第三方工具登录或使用服务，（二）第 9 项限制恶意程序干扰系统或秘密取数。京东违规订单规则修订公告（2024-04-09 发布）列非认可工具购货、领券等违规情形，可能关单或不发货。主站 robots 原文未取到，个人单次辅助读处罚未查到。 [用户协议](https://in.m.jd.com/help/app/register_info.html) · [违规订单修订公告](https://help.jd.com/user/notice/detail-657bf0c2e4b092fb71dedf3e.html) · [robots](https://www.jd.com/robots.txt)

### 11. 拼多多

- **官方 API。** 有开放平台和多多进宝推广相关接口，官方推广文档说明可在授权场景搜索推广商品。自然人申请权限、价格及普通消费者订单/价格提醒 API 未查到。 [开放平台](https://open.pinduoduo.com/) · [官方多多客推广文档](https://commoncdn.yangkeduo.com/pdd_oms/2021-07-21/629718ec7eb6bc6036b24ec4dfa6.pdf)
- **公开入口、提醒、网页。** 官网及帮助为公开入口，协议列网站、客户端、微信商城及小程序。官方帮助指向 App 的订单详情查看物流和售后。优先用 App 或微信小程序看订单。电脑完整下单流程、扫码方式、官方全品类降价提醒、RSS 与站点地图未查到。 [官网](https://www.yangkeduo.com/) · [帮助中心](https://www.yangkeduo.com/home/help/) · [用户协议](https://www.yangkeduo.com/pdd_user_services_agreement.pdf)
- **规则。** 《拼多多用户服务协议》V4.2 于 2026-02-16 生效。6.6、7、10 规定以账户行为等判断违约、采取处置，并限制未经许可复制利用平台信息。yangkeduo.com 的 robots 原文只有具名图片机器人组，未见通配组。pinduoduo.com 的同类原文、专门自动化条款和个人处罚个案未查到。 [协议原文](https://www.yangkeduo.com/pdd_user_services_agreement.pdf) · [官网 robots 原文](https://www.yangkeduo.com/robots.txt) · [pinduoduo.com robots](https://www.pinduoduo.com/robots.txt)

### 12. 美团 / 大众点评

- **官方 API。** 美团生态开放平台面向合作伙伴，申请填企业信息；商户可授权接单、订单查询、团购或预约等。个人消费者的点评全量数据、账号订单读写 API 和统一价格未查到。美团 App 的**小团**由厂商提供找店、订座等能力，适用已上线场景。 [生态开放平台](https://openapi.meituan.com/) · [能力介绍](https://developer.meituan.com/docs/biz/biz_2023243_d08aeca9-3a9a-4bdb-81ff-351e691defd2) · [美团小团公告](https://www.meituan.com/news/NN260727198008607)
- **公开入口、提醒、网页。** 大众点评商户单页、点评和美团城市信息可作公开入口，登录后的交易、团购券、提醒从原生 App 进入。官方大众点评客服有账号、写点评规则。现行网页全品类下单、公开 RSS、通用收藏涨降价提醒未查到。 [美团首页](https://www.meituan.com/) · [大众点评](https://www.dianping.com/) · [点评账号帮助](https://kf.dianping.com/csCenter/app/questions/17373) · [团购条款](https://portal-portm.meituan.com/webpc/protocolmanage/comment)
- **规则。** 《美团用户服务协议》用户行为第（8）项禁止未经书面许可用非认可程序抓取。智能助手条款适用于美团提供的能力。所查版本生效日未查到。《美团点评平台用户服务协议》第五节禁止未经书面许可用程序抓取内容，日期未查到。《大众点评用户服务条款》要求搜索引擎遵守 robots，规则中心版本 2022-12-05 生效。大众点评主站通配组允许笔记、禁止活动目录，具名组另有规则。美团主站 robots 原文未取到。 [美团协议](https://rules-center.meituan.com/m/detail/4) · [美团智能助手条款](https://rules-center.meituan.com/m/detail/guize/1516?activeRule=1) · [美团点评平台协议](https://h5.dianping.com/app/m-static-base-page/agreement.html?product=dpapp) · [大众点评条款](https://rules-center.meituan.com/m/detail/guize/11?activeRule=1) · [点评 robots 原文](https://www.dianping.com/robots.txt) · [美团 robots](https://www.meituan.com/robots.txt)
- **已知案例。** 上海知识产权法院披露，百度大量使用大众点评点评信息并形成替代，被判赔经济损失 300 万元及合理费用 23 万元。个人低频辅助读处罚未查到。 [法院案例](https://www.shzcfy.gov.cn/detail.jhtml?id=10009770)

### 13. 饿了么（淘宝闪购）

- **官方 API。** 饿了么开放平台现有文档面向商家及服务商，接入有审核与授权，可处理商家订单等。普通个人买家订单、配送状态或下单 API，以及个人认证、统一价格未查到。 [饿了么开放平台](https://open.faas.ele.me/) · [开发者协议](https://openapi-doc.faas.ele.me/v2/listen.html)
- **公开入口、提醒、网页。** 优先走淘宝闪购或淘宝官方入口看附近服务、订单状态。饿了么旧网页本次取页超时，现行电脑网页点餐、登录方式及消费者订单通知开关的统一说明未查到。 [饿了么旧官网](https://www.ele.me/) · [淘宝闪购协议](https://terms.alicdn.com/legal-agreement/terms/suit_bu1_other/suit_bu1_other201903201642_21599.html)
- **规则。** 《淘宝闪购用户服务协议》2026-10-15 生效，约定账号行为责任、正常交易与违约处置。同日生效的《淘宝闪购法律声明》禁止未获书面许可并完成评估的第三方智能体或自动程序访问服务，包括搜索、浏览。饿了么旧域 robots 原文未查到。第三方报道记录豆包工程机在淘宝闪购操作受限，个人低频读处罚未查到。 [用户协议](https://terms.alicdn.com/legal-agreement/terms/suit_bu1_other/suit_bu1_other201903201642_21599.html) · [淘宝闪购法律声明](https://terms.alicdn.com/legal-agreement/terms/c_platform_service_agreement/20261008175730962/20261008175730962.html) · [robots](https://www.ele.me/robots.txt) · [南方网报道](https://news.southcn.com/node_64549305f1/088c1976dd.shtml)

### 14. 携程 / 去哪儿 / 飞猪

- **官方 API。** 携程玩乐、去哪儿开放平台、飞猪传统开放平台有分销、供应商或商旅接口，须按应用申请、签协议或取得经营资质。去哪儿文档称部分航线数据注册并签电子协议后可申请。**飞猪 AI 开放平台**有机票、酒店、景点搜索，并引导用户打开商品页核对实时报价或预订；正式调用凭证在控制台申请，推广合作另需入驻。个人申请正式凭证的主体资质、统一定价和通用个人订单接口未查到。 [携程玩乐](https://ttdopen.ctrip.com/apiplatform/help-detail.do?no=88) · [去哪儿数据开放](https://open.qunar.com/detail/open) · [飞猪传统开放平台](https://open.fliggy.com/) · [飞猪 AI 文档](https://flyai.open.fliggy.com/docs/overview) · [飞猪凭证说明](https://flyai.open.fliggy.com/docs/quickstart) · [飞猪推广计划](https://flyai.open.fliggy.com/docs/partner)
- **公开入口、提醒、网页。** 三站官网提供机酒等搜索/预订入口，实际订单和支付按产品及账户而定。**去哪儿机票预约提醒**协议列邮件/SMS。携程有老版低价提醒帮助，当前国内入口未查到；Trip.com 另有现行官方价格追踪说明，地区版本分别看。携程现行协议列手机号注册和支持的第三方授权登录。飞猪一般机票降价订阅、三站官方 RSS 及去哪儿和飞猪的网页登录选项未查到。 [携程官网](https://www.ctrip.com/) · [携程登录条款](https://file.c-ctrip.com/files/6/bbz_rulecenter/2g26v12000tmt35odF773.html) · [去哪儿官网](https://www.qunar.com/) · [飞猪官网](https://www.fliggy.com/) · [去哪儿提醒](https://user.qunar.com/rules_sub.html) · [携程旧帮助](https://pages.ctrip.com/commerce/promote/201007/other/bzzx/index.html) · [Trip.com 价格追踪](https://hk.trip.com/guide/info/%E6%A9%9F%E7%A5%A8%E5%83%B9%E6%A0%BC%E8%BF%BD%E8%B9%A4.html)
- **规则。** 携程《平台用户服务协议》2024-12-27 生效版限制未经允许商用平台数据。新版 **2026-11-27 公示、2026-12-12 生效**。用户行为部分禁止未获准的软件和 AI 代理访问、读取或操作，另列携程明确支持的辅助工具。去哪儿《会员服务协议》涉及账号中止及使用责任，个人自动读专条未查到。《飞猪法律声明》信息管理一节禁止未经许可用机器人或自动程序取得内容，当前版本生效日未查到。携程主站 robots 通配组默认放行、列出会员、服务、联盟等例外；去哪儿、飞猪主站原文未取到。 [携程现行版本](https://file.c-ctrip.com/files/6/bbz_rulecenter/2g26v12000tmt35odF773.html) · [携程新版](https://rulecenter.ctrip.com/statics/rule/72/latest.html) · [去哪儿会员协议](https://user.qunar.com/rules.html) · [飞猪服务中心](https://service.fliggy.com/HelpCenterDetail.htm?id=1000096630) · [飞猪法律声明](https://terms.alicdn.com/legal-agreement/terms/Flyingpig/Flyingpig201907301019_39274.html) · [携程 robots 原文](https://www.ctrip.com/robots.txt) · [去哪儿 robots](https://www.qunar.com/robots.txt) · [飞猪 robots](https://www.fliggy.com/robots.txt)
- **已知案例。** 2026-04-10 网信办和国家铁路局约谈相关平台，6 月监管部门再约谈，涉及火车票销售的商业平台。普通个人低频读处罚未查到。 [4 月监管通报](https://www.cac.gov.cn/2026-04/10/c_1777558284141711.htm) · [6 月监管通报](https://www.samr.gov.cn/fldys/sjdt/gzdt/art/2026/art_c49189fc7bc94f8cbdb87a85bb2facb4.html)

### X（Twitter）

- **官方 API。** 开发者控制台创建项目/应用，按端点用应用身份或用户 OAuth。可查公开帖子、近期搜索，部分本人数据要用户授权及对应权限。个人可注册开发者并创建应用，无通用企业资质门槛。按量扣预购积分，普通帖子读取 $0.005/条。符合条件的本人数据读取（Owned Reads）为 $0.001/资源，即 1,000 个资源 $1。请求来自本人拥有的应用，认证用户须为应用所有者且目标账户 ID 与认证用户匹配，只覆盖价目列明的端点。 [API 概览](https://docs.x.com/x-api/introduction) · [公开价目](https://docs.x.com/x-api/getting-started/pricing) · [开发者许可协议](https://legal.x.com/data-terms/us/mla.html)
- **公开入口、提醒、网页。** 官方区分公开帖和受保护帖，后者仅本人及获准关注者可见。单条公开帖用直接链接，匿名时间线的可见范围未实测。优先用**移动端账号发帖通知铃铛**、站内/网页通知、邮件偏好。robots 公布站点地图。官方通用 RSS、网页登录态固定有效期和多端互踢规则未查到。 [公开与受保护帖](https://help.x.com/en/safety-and-security/public-and-protected-posts) · [移动推送](https://help.x.com/en/managing-your-account/notifications-on-mobile-devices) · [网页通知](https://help.x.com/en/managing-your-account/enabling-web-and-browser-notifications) · [邮件偏好](https://help.x.com/en/managing-your-account/updating-email-preferences)
- **规则。** 《X Terms of Service》2026-10-09 生效，第 4 节禁止未经事先书面同意爬取，要求用 X 发布的接口，并保留适用法律例外。《Automation rules》2026 年 4 月更新，禁止用非 API 方式脚本操控 X 网站，违规则可能暂停账号。主站 robots 通配组禁止全站，另列通知链接路径及 1 秒爬取间隔；该间隔与全站禁令同组。 [现行 ToS](https://x.com/en/tos) · [更新公告](https://blog.x.com/en/privacy/terms-updates) · [自动化规则](https://help.x.com/en/rules-and-policies/x-automation?lang=browser) · [robots 原文](https://x.com/robots.txt)
- **已知案例。** X 诉 Bright Data 是商业抓取并转售数据案。美国北加州联邦法院 2024-05-09 驳回当时的起诉，允许修改；此为早期条款下的诉讼，2025-04-18 法院仍在裁决部分反请求，终局未查到。未查到针对本人低频辅助读的公开处罚。 [法院命令](https://www.govinfo.gov/content/pkg/USCOURTS-cand-3_23-cv-03698/pdf/USCOURTS-cand-3_23-cv-03698-1.pdf) · [2025 年反请求裁定](https://www.govinfo.gov/content/pkg/USCOURTS-cand-3_23-cv-03698/pdf/USCOURTS-cand-3_23-cv-03698-5.pdf) · [现行 ToS](https://x.com/en/tos)

## 其他平台

### 12306

- **入口。** 铁路官方[车票查询页](https://kyfw.12306.cn/otn/leftTicket/init)和车次、余票查询供人工公开查看；未查到个人开放查询/购票 API、资质或价格。买票用官方网页/App 实名登录，官方网页登录页列扫码。**官方候补**对实名个人开放，无额外手续费，提交后预付票款。中国铁路 2026 年指南列每人最多 6 个订单，每单最多 60 个车次与日期组合。成功可收短信、微信或支付宝等通知。 [网站购票说明](https://kyfw.12306.cn/otn/gonggao/usersNeedToKnow.html?linktypeid=buy) · [官方网页登录](https://kyfw.12306.cn/otn/login/init) · [中国铁路 2026 候补指南](https://www.beijing.gov.cn/fuwu/bmfw/sy/jrts/202604/t20260430_4629701.html)
- **规则与已知案例。** 《服务条款》第 6 节第（3）项禁止用非认可的机器人等访问或登录，版本日期未查到。公开余票页也在该网站。两主站 robots 原文未取到。2024-12-11 官方声明未授权任何第三方售票及相关业务；2026-09-20 国铁集团通报，购票高峰期将 711.7 万笔交易放入慢速队列、拒绝 102.3 万笔交易出票。检察公开案例涉及外挂抢票和牟利。个人低频读取处罚未查到。 [服务条款](https://kyfw.12306.cn/otn/regist/rule) · [官方声明](https://www.12306.cn/mormhweb/zxdt/202412/t20241211_43192.html) · [国铁集团通报](https://www.beijing.gov.cn/fuwu/bmfw/sy/jrts/202609/t20260920_4871848.html) · [检察案例](https://www.sh.jcy.gov.cn/jajcx/xwzx/yasf/134762.jhtml) · [官网 robots](https://www.12306.cn/robots.txt) · [客运站 robots](https://kyfw.12306.cn/robots.txt)

### 滴滴 / 高德

- **入口与规则。** 滴滴企业开放平台面向企业用车，普通乘客个人 API 与费用未查到。滴滴代驾规则明列 App、网页等渠道，普通网约车网页全流程未核验。高德地图开放平台有个人认证及按能力配额，地图费用按产品规则。高德官方**打车 Skill**（2026-11-25 更新）配合官方 MCP，可报价、下单、查单和取消，文档要求下单/取消按流程确认。高德开放平台协议 4.12 限制未授权工具抓取或储存相关地图数据，现行生效日未查到。两站 robots 原文未取到。 [滴滴企业开放平台](https://open.es.xiaojukeji.com/questions/index?dchn=nosource) · [滴滴代驾用户规则](https://page.xiaojukeji.com/m/ddPage_0ab3seXp.html) · [高德认证](https://developer.amap.com/faq/account/certification/39670) · [高德配额与定价](https://lbs.amap.com/news/strategy-anouncment/) · [高德打车 Skill](https://lbs.amap.com/api/skill/ready-to-use/amap-ride-hailing-skill) · [高德开放平台协议](https://developer.amap.com/pages/terms/) · [滴滴 robots](https://www.didiglobal.com/robots.txt) · [高德 robots](https://www.amap.com/robots.txt)
- **已知案例。** 上海检察机关披露过商业售卖网约车司机抢单工具的案件，普通乘客个人辅助叫车处罚未查到。 [检察案例](https://www.sh.jcy.gov.cn/xwdt/yasf/133152.jhtml) · [高德打车确认流程](https://lbs.amap.com/api/skill/ready-to-use/amap-ride-hailing-skill)

### 快递（菜鸟 / 顺丰）

- **入口与规则。** 两家均有商务接入的查询和轨迹能力，菜鸟速递文档列商务接入流程，顺丰按客户及接口授权。个人通用接口申请和费用未查到。菜鸟 App 自带**到站通知**；顺丰网页有查件入口，按页面要求验证运单，个人寄件走官方渠道。菜鸟隐私指引描述用户授权关联的包裹查询范围；顺丰协议适用寄件和查询。自动化专门条款、两站 robots 原文及个人低频处罚未查到。 [菜鸟 App](https://www.cainiao.com/technology-cainiao-app.html?from=subHeaderClick) · [菜鸟接入](https://openapi.express.cainiao.com/docs/flow.html) · [菜鸟隐私指引](https://page.cainiao.com/guoguo/statements/privacy-20201120.html) · [顺丰查件](https://www.sf-express.com/chn/sc/waybill) · [顺丰开放平台](https://open.sf-express.com/Api?apiClassify=6&category=2) · [顺丰用户协议](https://www.sf-express.com/chn/sc/service) · [菜鸟 robots](https://www.cainiao.com/robots.txt) · [顺丰 robots](https://www.sf-express.com/robots.txt)

### Reddit

- **入口与规则。** 优先看公开社区及原生通知。Reddit 官方宣布 2026-11-13 停止 RSS 支持，普通订阅者无对应替代；版主可用 Devvit 通知。Data API 需事先获批并用 OAuth，合资格免费访问的 Wiki 列每客户端 100 次/分，商业用途需书面许可。公开数据应用和机器人需按公告于 2027-01-12 前迁移登记。2026-07-01《User Agreement》限制未经书面同意的 scraping，robots 通配组默认允许并列搜索、JSON、RSS 等路径例外，遗留 RSS 路径规则与服务退役公告并存。已知案例是 Reddit 对 Anthropic 的商业数据争议诉状，属于当事方主张。个人低频读取处罚未查到。 [Reddit 官方迁移与 RSS 公告](https://www.reddit.com/r/modnews/comments/1wubgvt/continuing_our_infrastructure_updates_whats/) · [通知设置](https://support.reddithelp.com/hc/en-us/articles/360043034552-How-do-I-opt-in-or-out-of-notifications) · [用户协议](https://redditinc.com/policies/user-agreement?trk=public_post_comment-text) · [API Wiki](https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki) · [审批规则](https://support.reddithelp.com/hc/en-us/articles/42728983564564-Responsible-Builder-Policy) · [robots 原文](https://www.reddit.com/robots.txt) · [Reddit 诉状](https://redditinc.com/hubfs/Reddit%20Inc/Content/PDFs/Docket%20Stamped%20Complaint.pdf)

### YouTube

- **入口与规则。** 公开频道和视频页可查看，优先**订阅铃铛**。个人可建 Google Cloud 项目，Data API 用密钥或 OAuth，官方列默认配额和超额审查，具体各方法消耗看文档。美国版《Terms of Service》（2023-12-15）限制自动访问，允许守 robots 的公共搜索引擎或事先书面许可者。robots 通配组限制搜索、登录、聊天、指定接口和视频 feed 路径，公布站点地图。个人低频辅助读处罚未查到。 [视频订阅通知](https://support.google.com/youtube/answer/3382248) · [API 配额](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits) · [条款](https://yt-terms.static.usercontent.goog/pdf/terms/20231215/en_us_20231215.pdf) · [robots 原文](https://www.youtube.com/robots.txt)

### LinkedIn

- **入口与规则。** 个人开发者可申请自助 OIDC，范围是授权身份资料等；平台数据另有产品审批，通用全量资料/消息 API 和报价未查到。公共公司页或职位页按可见范围打开，优先**职位邮件/站内提醒**。《User Agreement》8.2 和官方帮助禁止抓取、自动访问和自动发送等第三方工具；日期未查到。robots 通配组禁全站，文件顶部另声明需明确许可。商业案 hiQ 涉会员资料抓取，2022 年同意判决及永久禁令约束 hiQ。平台另有后续商业抓取诉讼披露。个人低频读取处罚未查到。 [OIDC](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2) · [职位提醒](https://www.linkedin.com/help/billing/answer/a511279) · [用户协议](https://ai.linkedin.com/legal/user-agreement) · [禁用工具](https://www.linkedin.com/help/linkedin/answer/a1341387) · [robots 原文](https://www.linkedin.com/robots.txt) · [hiQ 同意判决副本](https://newmedialaw.proskauer.com/wp-content/uploads/sites/49/2022/12/hiQvLinkedIn-Consent-Judgment-and-Permanent-Injunction-12-08-22.pdf) · [平台诉讼披露](https://news.linkedin.com/2025/linkedin-takes-legal-action-to-defend-member-privacy)

### Amazon

- **入口与规则。** Amazon.com 公开商品页，原生购物提醒看账号及地区。Creators API 面向 Associates 联盟参与者，有销售资格门槛，普通买家订单读写 API 和统一费用未查到。《Conditions of Use》限制未经许可的数据挖掘与自动提取，当前更新日未取到；robots 通配组禁购物车、登录、订单相关等路径。 [Creators API](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/introduction) · [Conditions of Use](https://www.amazon.com/gp/help/customer/display.html?nodeId=GLSBYFE9MGKKQXXM) · [robots 原文](https://www.amazon.com/robots.txt)
- **Comet 进展。** 2026-03-09 美国北加州联邦地区法院曾针对 Comet 助手访问登录后的 Amazon 账号签临时禁令。2026-08-04 第九巡回撤销临时禁令并发回续审，对当时记录下的 CFAA/CDAFA 访问要件给出判断，并保留 Amazon 通过合同等路径管控的空间。9 月 10 日驳回复审的法院令有公开副本。发回后案卷索引列 9 月 21 日修订诉状、11 月 24 日证据开示程序命令；实体终局判决未查到。这是 Amazon 对商业 Agent 提供方的诉讼。个人低频读取处罚未查到。 [一审临时禁令](https://www.govinfo.gov/content/pkg/USCOURTS-cand-3_25-cv-09514/pdf/USCOURTS-cand-3_25-cv-09514-0.pdf) · [第九巡回正式意见](https://cdn.ca9.uscourts.gov/datastore/opinions/2026/08/04/26-1444.pdf) · [复审令公开副本](https://www.courthousenews.com/wp-content/uploads/2026/09/amazon-perplexity-no-rehearing.pdf) · [公开案卷索引镜像](https://casemagic.ai/case/cand/3-25-cv-09514)

### 小宇宙 / 播客

- **入口与规则。** 优先读节目发布者的公开 RSS 或小宇宙公开节目/单集网页，用客户端订阅。小宇宙有账号登录入口，现行个人读写 API、企业资质、价格、自动化条款日期及 robots 原文未查到，个人处罚未查到。 [小宇宙公开节目](https://www.xiaoyuzhoufm.com/podcast/6317fcc1e50e37575adb1e27) · [小宇宙登录与协议入口](https://accounts.xiaoyuzhoufm.com/login) · [Apple 播客 RSS 分发说明](https://podcasters.apple.com/zh-cn/support/5108-how-apple-podcasts-distributes-your-shows-to-listeners) · [小宇宙 robots](https://www.xiaoyuzhoufm.com/robots.txt)

### GitHub

- **入口与规则。** 公开仓库、Releases 和 Watch 可用，Watch 支持仅订阅 Releases 及网页或邮件。个人 REST API 公共未认证常规限额 60 次/小时，认证通常 5,000 次/小时，按不同凭证及端点另有限额。条款 H 及《Acceptable Use Policies》限制滥用、垃圾活动与特定用途的抓取；robots 通配组列多项细分路径限制，原文建议优先 API。个人低频合规 API 使用处罚未查到。 [REST 限额](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) · [通知](https://docs.github.com/en/subscriptions-and-notifications/get-started/configuring-notifications) · [服务条款](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service) · [可接受使用政策](https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies) · [robots 原文](https://github.com/robots.txt)

### 什么值得买

- **入口与规则。** 公开好价页、官方 **RSS 订阅中心**和**降价提醒**优先。现行个人开放 API、资质与价格未查到；用户协议有官方入口，当前自动化专项条款、版本日期、robots 原文及个人处罚未查到。 [RSS 中心](https://www.smzdm.com/dingyue) · [降价提醒](https://m.smzdm.com/html/price_reminder/) · [用户协议](https://h5.smzdm.com/user/register/provision) · [robots](https://www.smzdm.com/robots.txt)

### 大麦 / 猫眼

- **入口与规则。** 看官方项目、影院和场次页。大麦帮助列 PC 与移动网页购票，具体项目以购票页提示为准；猫眼有想看入口，通用开售通知覆盖未查到，项目如提供原生提醒优先用。猫眼专业版是行业数据服务，个人票务 API、资质与价格未查到。大麦《用户服务协议》2024-03-26 生效，行为规范第（11）项限制自动化工具接入。猫眼平台协议适用各票务渠道，自动化专条、版本日期及两站 robots 原文未查到。最高法披露商业销售票务抢票软件被认定不正当竞争。个人低频读取处罚未查到。 [大麦 PC 购票](https://help.damai.cn/helpPage.htm?pageId=7) · [大麦用户协议](https://help.damai.cn/helpPage.htm?pageId=38) · [大麦订票条款](https://help.damai.cn/helpPage.htm?pageId=101) · [猫眼项目](https://i.maoyan.com/maoyan-app/home) · [猫眼协议](https://m.maoyan.com/terms.html) · [猫眼专业版](https://pro.maoyan.com/) · [最高法案例](https://enipc.court.gov.cn/zh-cn/news/view-4205.html) · [大麦 robots](https://www.damai.cn/robots.txt) · [猫眼 robots](https://www.maoyan.com/robots.txt)

### 医院挂号类

医院、卫健委 App/公众号/小程序、官方网页按当地预约须知办，广州等有官方统一预约入口。个人通用 API、资质和统一价格未查到，挂号费和号源以当地机构为准，robots 与条款逐站适用。登录后在当地官方入口看本人预约状态。深圳检察机关披露过抢号牟利获刑案例。个人低频读取处罚未查到。 [广州官方预约须知](https://guahao.wjw.gz.gov.cn/help_gh.xhtml) · [广州卫健委问答](https://wjw.gz.gov.cn/zmhd/cjwt/zczy/content/post_9253008.html) · [深圳检察案例](https://www.shenzhen.jcy.gov.cn/lhjc/yasf/content/post_1951084.html)

## 法律与行业规则

- **《反不正当竞争法》2025 修订。** 2025-06-27 通过，2025-10-15 施行。第 13 条规制经营者以不正当方式取得、使用其他经营者合法持有的数据，并损害其合法权益、扰乱市场竞争秩序等行为。个人自用判断应结合行为主体、用途、规模和影响。2025 年最高法数据权益指导性案例可用于区分正常使用、商业搬运与数据交易。 [法律文本](https://www.csrc.gov.cn/beijing/c105536/c7582544/content.shtml) · [最高法指导性案例](https://www.court.gov.cn/zixun/xiangqing/474431.html)
- **《网络数据安全管理条例》。** 2025-01-01 施行。第 18 条要求网络数据处理者用自动化工具访问、收集数据时评估影响，不得非法侵入或干扰网络服务；第 24 条涉及自动采集时对非必要或未依法取得同意的个人信息删除、匿名化及法定例外。 [国家行政法规库](https://xzfg.moj.gov.cn/front/law/detail?LawID=1734)
- **《个人信息保护法》。** 2021-11-01 施行。第 72 条排除自然人因个人或家庭事务处理个人信息的情形。若涉及向他人提供服务或传播他人信息，须按具体用途判断。第 28 条列医疗健康、行踪轨迹等敏感个人信息。 [法律文本](https://www.cac.gov.cn/2021-08/20/c_1631050028355286.htm)
- **《网络反不正当竞争暂行规定》。** 2024-09-01 施行，规制虚假交易、虚假互动及妨碍网络产品服务等经营行为。2025-09-01 起《人工智能生成合成内容标识办法》生效，发布生成合成内容涉及声明和标识义务。 [市监总局规章和解读](https://www.samr.gov.cn/jjj/sjdt/gzdt/art/2024/art_8e9627cb1f784af58ffb5bae747074b2.html) · [标识办法](https://www.cac.gov.cn/2025-03/14/c_1743654684782215.htm)
- **2026 智能体互联和终端。** GB/Z 185.1–185.6-2026（总体架构、身份码、身份管理、描述、发现、交互）于 2026-05-22 发布，属于国家标准化指导性技术文件。GB/Z 177 系列规范终端智能化分级。终端智能体与设备交互要求有国家标准计划，部分后续互联项目仍在制定或征求意见。 [国标公告](https://openstd.samr.gov.cn/bzgk/std/nd?no=2781) · [工信部终端分级发布](https://www.miit.gov.cn/gyhxxhb/jgsj/dzxxsnew/bzgf/art/2026/art_d5c1209b889b45fa97d4562845b1e184.html) · [国家标准计划](https://std.samr.gov.cn/gb/search/gbDetailedCNF?id=570895B4130093D1E06397BE0A0A7ECC)
- **任务执行安全。** 《智能体任务执行安全要求》T/GDBX 107—2025 是广东省标准化协会于 2025-06-13 发布并实施的团体标准。2026 年还有 T/TAF 363.1—2026 等终端智能体产品和服务团体标准，以及 2026-11-06 发布的工信厅信管〔2026〕42 号智能体终端设备进网管理通知，要求相关企业加强权限、任务执行和用户权益管理。网安标委 2026-09-18 公示《智能体系统开发安全指南》征求意见稿。未查到同名《终端智能体任务执行安全要求》已生效的国家标准。 [广东省标准化协会发布公告](https://www.gdsbx.org/xhtz/info_87.aspx?itemid=2271) · [TAF 标准条目](https://taf.org.cn/StdDetail.aspx?stdType=TAF&uid=f49aaab2-4fa8-4dea-bd8b-dcc9a924e8e5) · [工信部进网通知](https://www.miit.gov.cn/jgsj/xgj/sbgl/art/2026/art_1a83077d0f334f41a00d468e56df5303.html) · [网安标委公告索引](https://www.tc260.org.cn/202610)
- **平台对手机和浏览器 Agent 的态度。** 厂商正式支持的路径已有差异化：微博允许经认证和授权的 Agent 使用官方 CLI，飞猪开放旅游搜索，美团推出站内小团，京东设有官方 AI 购，高德开放打车 Skill，携程新版协议规定仅使用其明确支持的代理。小红书对托管运营进行专项治理，Amazon 通过诉讼争议第三方 Agent 访问账号。豆包自身发布的产品资料说明跨应用操作能力。第三方报道记录 2025 年预览版在微信有登录异常，在淘宝、闲鱼、淘宝闪购等有验证、闪退或退出，在支付宝或部分银行应用有受限现象。相关平台联合作出处置的公告、各 App 对所有 Agent 的统一适用政策未查到。 [微博官方 CLI](https://open.weibo.com/cli) · [飞猪 AI](https://flyai.open.fliggy.com/) · [美团公告](https://www.meituan.com/news/NN260727198008607) · [京东 AI 购协议](https://joyai-user-protocol-pro.pf.jd.com/) · [高德官方文档](https://lbs.amap.com/api/skill/ready-to-use/amap-ride-hailing-skill) · [携程公示](https://rulecenter.ctrip.com/statics/rule/72/latest.html) · [Amazon 上诉意见](https://cdn.ca9.uscourts.gov/datastore/opinions/2026/08/04/26-1444.pdf) · [豆包官网](https://o.doubao.com/) · [南方网报道](https://news.southcn.com/node_64549305f1/088c1976dd.shtml) · [证券时报报道](https://epaper.stcn.com/att/202512/11/af6aeaad-5da8-42e6-b235-273660b7a4d1.pdf)

## 未查到

- **登录态。** 所列平台适用于 Linux 网页会话的固定有效期和多端互踢条件未查到。部分协议列有长期不活动的账号处理条款。各接口的 OAuth 有效期仅适用于对应授权。
- **个人处罚。** 未查到以“低频、本人单账号、仅辅助阅读”为明确事实基础的公开处罚或裁判。已知案例包括商业抓取及转售、扰乱购票秩序和 AI 托管发布。
- **开放能力。** 小红书笔记通用读接口、微信订阅号读者接口、豆瓣/贴吧现行个人接口、国内电商和旅行平台通用个人买家订单读写、12306 余票与售票个人开放 API 未查到。已开放的授权接口、资格和查到的价目见各平台。
- **robots 原文。** 小红书、微博桌面主站、公众号文章主机、贴吧、淘宝、天猫、京东、拼多多 pinduoduo.com、美团、饿了么、去哪儿、飞猪、12306 双主机、滴滴、高德、菜鸟、顺丰、小宇宙、什么值得买、大麦和猫眼的所列主机在本次直接取原文时未返回可核验文本。
- **公告与规则状态。** 小红书 2026 年 3 月和 7 月 AI 托管治理公告的原帖、豆包冲突中各被操作平台的正式专项公告、Amazon v. Perplexity 发回后的实体终局、同名《终端智能体任务执行安全要求》已生效国家标准未查到。

## 关键引用原文复核（10 条）

复核日期为 **2026-11-29**。“成功”指打开原始发布页面或裁判 PDF 并能读取相应条文。“失败”包含页面可达但正文取不到的情况。

| # | 原文 | 打开结果 | 与正文是否一致 |
|---|---|---|---|
| 1 | [小红书用户服务协议](https://agree.xiaohongshu.com/h5/terms/ZXXY20220331001/-1) | 失败，取得页面外壳，正文无可读文本 | 无法核对国内现行条款和日期。正文保留“未查到”。7 月治理范围另引第三方公开转述。 |
| 2 | [微博服务使用协议](https://www.weibo.com/signup/v5/protocol) | 成功，官方 www 页面可读 | 一致。1.3.2、4.5、4.5.1 涉未获许可的程序抓取和自动化行为。 |
| 3 | [知乎协议](https://www.zhihu.com/term/zhihu-terms) | 成功 | 一致。第 9 项涉及未经许可自动接入采集，知识产权第 10 项涉及抓取，2025-03-25 生效。 |
| 4 | [抖音用户服务协议](https://www.douyin.com/draft/douyin_agreement/douyin_agreement_user.html?id=6773906068725565448) | 成功 | 一致。2.4 明列未经书面授权的爬虫，5.1、5.3 涉自动采集，7.1 列处置，2026-02-20 生效。 |
| 5 | [腾讯微信软件许可及服务协议](https://oper.my-qcloud.com/cgi-bin/readtemplate?lang=zh_CN&s=default&t=weixin_agreement) | 成功 | 一致。8.2.1.6 写明未经开发或授权的工具登录、使用和自动读取，约束微信软件与服务。 |
| 6 | [淘宝网法律声明](https://terms.alicdn.com/legal-agreement/terms/c_platform_service_agreement/20250822113153903/20250822113153903.html) | 成功 | 一致。所引版本 2026-10-19 生效，明列第三方智能体和自动化程序，包括搜索、浏览。 |
| 7 | [闲鱼社区法律声明](https://terms.alicdn.com/legal-agreement/terms/suit_bu1_taobao/suit_bu1_taobao202103061039_91765.html) | 成功 | 一致。2026-10-07 生效，第三方智能体访问须事先书面许可并完成评估，包括商品浏览。 |
| 8 | [12306 服务条款](https://kyfw.12306.cn/otn/regist/rule) | 成功 | 一致。第 6 节第（3）项包含非认可机器人访问或登录，适用公开查询所在网站。 |
| 9 | [X Terms of Service](https://x.com/en/tos) | 成功 | 一致。2026-10-09 生效，自行爬取须事先书面同意，适用法律例外，官方 API 另有权限。 |
| 10 | [Amazon v. Perplexity，第九巡回上诉法院裁定](https://cdn.ca9.uscourts.gov/datastore/opinions/2026/08/04/26-1444.pdf) | 成功 | 一致。2026-08-04 撤销临时禁令并发回，案件对象为商业 Agent 提供方。 |
