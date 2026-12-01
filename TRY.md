# 第一次登录和试用

在 Linux 那台机器上做 1 到 4，在自己的电脑上做 5 以后。

1. 装 Chrome、TigerVNC、noVNC（要管理员密码，只需一次）。

   ```sh
   cd /tmp && wget https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb && sudo apt install ./google-chrome-stable_current_amd64.deb tigervnc-standalone-server novnc websockify fonts-noto-cjk
   ```

2. 生成服务并启动。源码放在哪里就从哪里跑，之后不要挪动，服务文件记着这个路径。

   ```sh
   cd /data/pa-work/pa-browser/v1/src && ./node_modules/.bin/pa-browser install
   ```

   ```sh
   systemctl --user daemon-reload && systemctl --user enable --now pa-browser-chrome.service pa-browser-view.service
   ```

3. 看三样是不是都在线，WebGL 一行应写着 RX 7800 XT。

   ```sh
   ./node_modules/.bin/pa-browser status
   ```

4. 给 DSH 装插件，再按 README 的例子加“浏览器助理”，重启 DSH。

   ```sh
   dsh plugin --profile pa add "$PWD/packages/dsh"
   ```

5. 在自己的电脑上开隧道，窗口别关。

   ```sh
   ssh -N -L 6087:127.0.0.1:6087 <Linux 那台>
   ```

6. 浏览器打开 <http://127.0.0.1:6087/vnc.html?autoconnect=1&resize=scale>。看到的就是那台机器上的 Chrome。登录你想让 PA 用的网站，勾“记住登录”或“保持登录”。密码可以用左侧剪贴板面板粘贴。

7. 登完等一分钟再重启或断电（Chrome 隔一会儿才把登录写进磁盘）。想确认就重启一次 Chrome，再开网站看登录还在不在。

   ```sh
   systemctl --user restart pa-browser-chrome
   ```

8. 试这几句，从只读开始：
   - “看看我最近三个订单到哪了。”
   - “帮我查某件东西的价格和前十条评价。”
   - “把这张图传到某网站的草稿里，先别发。”
   - “帮我下单某件便宜的东西。” 应停在付款前，告诉你买什么、多少钱、去哪里付。
   - 退出某个网站的登录再让它去办，应发来登录链接；你登好回一句“好了”，它接着办。

9. 记下哪个网站拦了它：`~/.local/share/pa/pa-browser/blocked.jsonl`。只有网站名和原因，没有网址参数。

误拦了不该拦的，或该停没停，把那句“原因：…按钮：…”发给我就够了。
