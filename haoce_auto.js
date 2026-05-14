/**
 * ============================================================================
 *  好策 App 自动答题脚本 (AutoX.js / AutoJs6)
 *  目标：完成指定书籍"学期计划与检测题"下全部题目
 *  运行环境：AutoX.js v6+ / AutoJs6 v6.7+ on HarmonyOS / Android（华为机型）
 *
 *  本版本基于 adb 实测 UI 完成的精准适配：
 *    - 好策 = uni-app/WebView 应用 (io.dcloud.PandoraEntryActivity)
 *    - 大部分 TextView 不 clickable，但卡片父级 View 是 clickable
 *      并把整段文本写进 content-desc，可直接用 descContains 选择
 *    - 题目原文完整地写在题目卡片的 content-desc 里，无需 OCR
 *    - 答题页含两个 EditText：第一个 enabled=false (只读题目)，
 *      第二个 enabled=true (答题输入框)
 *    - 学期计划与检测题表格在图书详情页"顶部"，进入后需向下拖
 *      （swipe finger from low-y to high-y）才能露出
 *
 *  键位：脚本运行时按【音量上键】可强制停止
 * ============================================================================
 */

"auto";

/* -------------------------------------------------------------------------- */
/*  1. CONFIG                                                                 */
/* -------------------------------------------------------------------------- */
const CONFIG = {
    /* ---- 大模型 API (OpenAI Responses API 协议) ---- */
    API_URL : "your_api_url_here",
    API_KEY : "your_api_key_here",
    MODEL   : "your_model_name_here",
    SYSTEM_PROMPT : "",
    BOOK_CONTEXT  : "",

    /* ---- 业务目标 ---- */
    TARGET_APP_NAME : "好策",
    TARGET_APP_PKG  : "app.haoce.com",
    TARGET_COLLEGE  : "外国语学院",
    TARGET_BOOK     : "无声告白",   // 可在启动弹窗中修改，部分匹配即可
    SECTION_TITLE   : "学期计划与检测题",
    QUESTION_BTN_KEY: "检测",
    QUESTION_CARD_KEY: "任选一题",    // 题目卡片 desc 必含字样

    /* ---- 时序参数 ---- */
    SHORT_WAIT  : 800,
    PAGE_WAIT   : 2500,
    UI_TIMEOUT  : 10000,
    API_TIMEOUT : 45000,
    MAX_RETRY   : 3,

    /* ---- 行为开关 ---- */
    SKIP_IF_ANSWERED : true,   // 若答题框已有内容则跳过该题
    MIN_ANSWERED_LEN : 20,     // 已有这么多字符即视作已答过
    DRY_RUN          : false,  // false=正式点击完成编辑；true=只填答案不提交

    DEBUG : true,
    LOG_FILE : "/sdcard/haoce_run.log",
    CONFIG_FILE : "/sdcard/haoce_config.json",
    SHOW_CONFIG_UI : true,
};

/* -------------------------------------------------------------------------- */
/*  2. 通用工具                                                               */
/* -------------------------------------------------------------------------- */
function log(){
    var parts = [];
    for(var i=0;i<arguments.length;i++){
        try { parts.push(String(arguments[i])); } catch(e){ parts.push("<object>"); }
    }
    var line = "[" + new Date().toISOString() + "] " + parts.join(" ");
    if(CONFIG.DEBUG) console.log(line);
    try { files.append(CONFIG.LOG_FILE, line + "\n"); } catch(e){}
}
function sleep(ms){ java.lang.Thread.sleep(ms); }

function trimText(value){
    return String(value === null || typeof value === "undefined" ? "" : value).trim();
}

function readJsonFile(path){
    try {
        if(!files.exists(path)) return null;
        var raw = files.read(path);
        if(!raw || !trimText(raw)) return null;
        raw = String(raw).replace(/^\uFEFF/, "");
        return JSON.parse(raw);
    } catch(e){
        toast("读取配置失败，使用默认配置");
        try { console.warn("读取配置失败：" + e); } catch(e2){}
        return null;
    }
}

function loadUserConfig(){
    var saved = readJsonFile(CONFIG.CONFIG_FILE);
    if(!saved) return;
    var keys = [
        "API_URL", "API_KEY", "MODEL", "SYSTEM_PROMPT", "BOOK_CONTEXT",
        "TARGET_COLLEGE", "TARGET_BOOK", "SKIP_IF_ANSWERED", "MIN_ANSWERED_LEN",
        "DRY_RUN", "SHOW_CONFIG_UI"
    ];
    for(var i=0;i<keys.length;i++){
        var key = keys[i];
        if(typeof saved[key] !== "undefined" && saved[key] !== null){
            CONFIG[key] = saved[key];
        }
    }
}

function saveUserConfig(){
    var data = {
        API_URL: CONFIG.API_URL,
        API_KEY: CONFIG.API_KEY,
        MODEL: CONFIG.MODEL,
        SYSTEM_PROMPT: CONFIG.SYSTEM_PROMPT,
        BOOK_CONTEXT: CONFIG.BOOK_CONTEXT,
        TARGET_COLLEGE: CONFIG.TARGET_COLLEGE,
        TARGET_BOOK: CONFIG.TARGET_BOOK,
        SKIP_IF_ANSWERED: CONFIG.SKIP_IF_ANSWERED,
        MIN_ANSWERED_LEN: CONFIG.MIN_ANSWERED_LEN,
        DRY_RUN: CONFIG.DRY_RUN
    };
    try {
        files.write(CONFIG.CONFIG_FILE, JSON.stringify(data, null, 2));
    } catch(e){
        toast("保存配置失败：" + e.message);
    }
}

function maskApiKey(key){
    key = trimText(key);
    if(!key) return "(未填写)";
    if(key.length <= 12) return "******";
    return key.substring(0, 7) + "..." + key.substring(key.length - 4);
}

function askConfigValue(title, currentValue){
    try {
        var value = dialogs.rawInput(title, String(currentValue || ""));
        if(value === null || typeof value === "undefined") return null;
        return String(value);
    } catch(e){
        toast("配置输入失败：" + e.message);
        return null;
    }
}

function showConfigUi(){
    if(!CONFIG.SHOW_CONFIG_UI) return;
    try {
        var summary =
            "API URL: " + CONFIG.API_URL + "\n" +
            "API Key: " + maskApiKey(CONFIG.API_KEY) + "\n" +
            "模型: " + CONFIG.MODEL + "\n" +
            "书籍: " + CONFIG.TARGET_BOOK + "\n\n" +
            "点“确定”修改配置，点“取消”直接运行。";
        var edit = dialogs.confirm("好策自动答题配置", summary);
        if(!edit) return;

        var url = askConfigValue("大模型 API URL", CONFIG.API_URL);
        if(url !== null && trimText(url)) CONFIG.API_URL = trimText(url);

        var key = askConfigValue("API Key（留空保持不变）", "");
        if(key !== null && trimText(key)) CONFIG.API_KEY = trimText(key);

        var model = askConfigValue("模型名称", CONFIG.MODEL);
        if(model !== null && trimText(model)) CONFIG.MODEL = trimText(model);

        var book = askConfigValue("书籍名称（支持部分匹配）", CONFIG.TARGET_BOOK);
        if(book !== null && trimText(book)) CONFIG.TARGET_BOOK = trimText(book);

        var context = askConfigValue("书籍补充背景（可留空）", CONFIG.BOOK_CONTEXT);
        if(context !== null) CONFIG.BOOK_CONTEXT = trimText(context);

        var customPrompt = askConfigValue("额外系统提示（可留空）", CONFIG.SYSTEM_PROMPT);
        if(customPrompt !== null) CONFIG.SYSTEM_PROMPT = trimText(customPrompt);

        saveUserConfig();
        toast("配置已保存");
    } catch(e2){
        toast("配置界面异常，继续使用当前配置");
        try { console.warn("配置界面异常：" + e2); } catch(e3){}
    }
}

function buildSystemPrompt(){
    var bookPart = trimText(CONFIG.TARGET_BOOK) ?
        ("当前书籍：" + trimText(CONFIG.TARGET_BOOK) + "。") :
        "当前书籍以题目内容为准。";
    var prompt =
        "你是一名课程任务答题助手。" +
        bookPart +
        "请根据题目、书名和必要的书籍内容作答。" +
        "请用与题目相同的语言回答；如果题目主要是英文，整篇答案必须只使用英文，不要使用中文。" +
        "直接给出题目要求的答案本身，不要寒暄、不要解释、不要重复题目。" +
        "若任务要求字数下限（例如 ≥50 words），务必满足；" +
        "若给出多道题让任选一题，只回答第一道题即可。" +
        "答案应通顺、完整，不要换行符之外的其它 markdown 符号。";
    if(trimText(CONFIG.BOOK_CONTEXT)){
        prompt += "\n书籍补充背景：" + trimText(CONFIG.BOOK_CONTEXT);
    }
    if(trimText(CONFIG.SYSTEM_PROMPT)){
        prompt += "\n额外要求：" + trimText(CONFIG.SYSTEM_PROMPT);
    }
    return prompt;
}

/** 控件是否拥有可见 bounds（uni-app 隐藏元素 bounds=[0,0][0,0]） */
function isVisible(node){
    if(!node) return false;
    try {
        const b = node.bounds();
        return b && b.width() > 0 && b.height() > 0;
    } catch(e){ return false; }
}

/** 节点中心坐标点击（适用于 clickable=false 的容器） */
function tapNode(node){
    if(!node) return false;
    const b = node.bounds();
    click(b.centerX(), b.centerY());
    return true;
}

/** 优先用 clickable 祖先 .click()，否则坐标点击 */
function smartClick(node){
    if(!node) return false;
    var cur = node;
    for(var i=0;i<6 && cur;i++){
        try { if(cur.clickable()){ cur.click(); return true; } } catch(e){}
        cur = cur.parent();
    }
    return tapNode(node);
}

/** 向上滑动一段（让页面顶部内容露出）—— 模拟手指从下往上拖屏幕 */
function dragToTop(times){
    times = times || 1;
    var dev = device;
    var cx = dev.width / 2;
    for(var i=0;i<times;i++){
        // 手指从 y=300 拖到 y=2200 → 内容下移，露出顶部
        swipe(cx, 300, cx, 2200, 600);
        sleep(500);
    }
}
/** 向下滑动一段（用于翻页查找更多内容） */
function dragToBottom(times){
    times = times || 1;
    var cx = device.width / 2;
    for(var i=0;i<times;i++){
        swipe(cx, 2200, cx, 600, 500);
        sleep(400);
    }
}

/* -------------------------------------------------------------------------- */
/*  3. LLM 调用 (OpenAI Responses API)                                        */
/* -------------------------------------------------------------------------- */
function askLLM(question){
    for(var i=0;i<CONFIG.MAX_RETRY;i++){
        try {
            var resp = http.postJson(CONFIG.API_URL, {
                model        : CONFIG.MODEL,
                instructions : buildSystemPrompt(),
                input        : question,
                temperature  : 0.3,
                stream       : false,
            }, {
                headers: {
                    "Authorization": "Bearer " + CONFIG.API_KEY,
                    "Content-Type" : "application/json",
                },
                timeout: CONFIG.API_TIMEOUT,
            });
            var body = resp.body.json();
            if(body && typeof body.output_text === "string" && body.output_text.trim()){
                return body.output_text.trim();
            }
            if(body && Array.isArray(body.output)){
                var parts = [];
                for(var m=0;m<body.output.length;m++){
                    var msg = body.output[m];
                    if(msg && Array.isArray(msg.content)){
                        for(var p=0;p<msg.content.length;p++){
                            var c = msg.content[p];
                            if(c && typeof c.text === "string") parts.push(c.text);
                        }
                    }
                }
                if(parts.length) return parts.join("\n").trim();
            }
            if(body && body.choices && body.choices[0] &&
               body.choices[0].message && body.choices[0].message.content){
                return body.choices[0].message.content.trim();
            }
            log("LLM 返回无可解析内容：", JSON.stringify(body).substring(0, 300));
        } catch(e){
            log("LLM 调用失败 (第"+(i+1)+"次)：", e.message);
            sleep(1500);
        }
    }
    return null;
}

/* -------------------------------------------------------------------------- */
/*  4. 业务步骤                                                               */
/* -------------------------------------------------------------------------- */

function launchApp(){
    log("启动 App：", CONFIG.TARGET_APP_PKG);
    try { app.launchPackage(CONFIG.TARGET_APP_PKG); } catch(e1){
        log("app.launchPackage 失败：", e1.message);
    }
    sleep(CONFIG.PAGE_WAIT);
    try {
        if(currentPackage() !== CONFIG.TARGET_APP_PKG){
            log("launchPackage 未切到目标包，尝试 launchPackage 全局函数");
            launchPackage(CONFIG.TARGET_APP_PKG);
        }
    } catch(e2){
        log("launchPackage 兜底失败：", e2.message);
    }
    sleep(CONFIG.PAGE_WAIT);
    try {
        if(currentPackage() !== CONFIG.TARGET_APP_PKG){
            log("仍未切到目标包，尝试 monkey 启动");
            shell("monkey -p " + CONFIG.TARGET_APP_PKG + " -c android.intent.category.LAUNCHER 1", false);
        }
    } catch(e3){
        log("monkey 兜底失败：", e3.message);
    }
    sleep(CONFIG.PAGE_WAIT * 2);
    try { log("当前前台包：", currentPackage()); } catch(e4){}
}

/** 第 1 步：首页 → 外国语学院 */
function gotoCollege(){
    log("→ 进入学院：", CONFIG.TARGET_COLLEGE);
    if(isCollegeBookListPage()){
        log("已在学院书单页：", currentTopBarTitle());
        return;
    }
    var node = findVisibleTextNode(CONFIG.TARGET_COLLEGE, false) || findVisibleDescNode(CONFIG.TARGET_COLLEGE);
    if(!node){
        tapReadTab();
        dragToTop(2);
        var deadline = new Date().getTime() + CONFIG.UI_TIMEOUT;
        while(new Date().getTime() < deadline){
            node = findVisibleTextNode(CONFIG.TARGET_COLLEGE, false) || findVisibleDescNode(CONFIG.TARGET_COLLEGE);
            if(node) break;
            dragToTop(1);
            sleep(500);
        }
    }
    if(!node) throw new Error("未找到学院入口：" + CONFIG.TARGET_COLLEGE);
    // 文字本身 clickable=false，但卡片整个区域可点击；用坐标点中心更稳
    tapNode(node);
    sleep(CONFIG.PAGE_WAIT);
}

function searchAndOpenBookFromCollegeList(){
    if(!isCollegeBookListPage()) return false;

    log("直接读取书名失败，尝试通过学院书单搜索框定位：", CONFIG.TARGET_BOOK);
    click(Math.floor(device.width * 0.50), Math.floor(device.height * 0.36));
    sleep(CONFIG.SHORT_WAIT);
    try {
        setText(CONFIG.TARGET_BOOK);
    } catch(e1){
        log("搜索框 setText 失败：", e1.message);
    }
    sleep(CONFIG.PAGE_WAIT);

    var t = findVisibleTextNode(CONFIG.TARGET_BOOK, false);
    if(t){
        var b = t.bounds();
        log("搜索后点击书名坐标：", b.centerX(), b.centerY());
        click(b.centerX(), b.centerY());
        sleep(CONFIG.PAGE_WAIT);
        if(waitForActiveTargetBookDetail(3500)) return true;
        if(isActiveBookDetailVisible()){
            back();
            sleep(CONFIG.PAGE_WAIT);
        }
    }

    var ys = [
        Math.floor(device.height * 0.52),
        Math.floor(device.height * 0.60),
        Math.floor(device.height * 0.68)
    ];
    for(var i=0;i<ys.length;i++){
        log("搜索后使用坐标兜底点击候选图书：", Math.floor(device.width * 0.58), ys[i]);
        click(Math.floor(device.width * 0.58), ys[i]);
        sleep(CONFIG.PAGE_WAIT);
        if(waitForActiveTargetBookDetail(3500)) return true;
        if(isActiveBookDetailVisible()){
            back();
            sleep(CONFIG.PAGE_WAIT);
        }
    }
    return false;
}

/** 第 2 步：学院页 → 点击图书 */
function gotoBook(){
    log("→ 打开图书：", CONFIG.TARGET_BOOK);
    if(isActiveTargetBookDetail()){
        log("已在目标图书详情页：", currentTopBarTitle());
        return;
    }
    if(!leaveActiveBookDetailIfWrongTarget()){
        throw new Error("当前停在非目标图书详情页，无法返回图书列表：" + currentTopBarTitle());
    }

    log("图书列表状态：title=", currentTopBarTitle(), "collegePage=", isCollegeBookListPage(), "targetVisible=", isTargetBookVisibleOnCurrentPage());
    if(isCollegeBookListPage() && !isTargetBookVisibleOnCurrentPage()){
        if(searchAndOpenBookFromCollegeList()) return;
    }

    for(var i=0;i<8;i++){
        var t = findVisibleTextNode(CONFIG.TARGET_BOOK, false);
        if(t){
            var b = t.bounds();
            log("点击书名坐标：", b.centerX(), b.centerY());
            click(b.centerX(), b.centerY());
            sleep(CONFIG.PAGE_WAIT);
            if(waitForActiveTargetBookDetail(3500)) return;
            // 有些 WebView 只响应卡片左侧或整行，未进入时补点一次行中部。
            click(device.width / 2, b.centerY());
            sleep(CONFIG.PAGE_WAIT);
            if(waitForActiveTargetBookDetail(3500)) return;
            if(isActiveBookDetailVisible()){
                back();
                sleep(CONFIG.PAGE_WAIT);
            }
        }
        var n = findVisibleDescNode(CONFIG.TARGET_BOOK);
        if(n){
            smartClick(n);
            sleep(CONFIG.PAGE_WAIT);
            if(waitForActiveTargetBookDetail(3500)) return;
            if(isActiveBookDetailVisible()){
                back();
                sleep(CONFIG.PAGE_WAIT);
            }
        }
        dragToBottom();
    }
    if(searchAndOpenBookFromCollegeList()) return;
    throw new Error("未能打开图书：" + CONFIG.TARGET_BOOK);
}

function nodeText(node){
    if(!node) return "";
    try {
        var d = node.desc();
        if(d) return String(d);
    } catch(e1){}
    try {
        var t = node.text();
        if(t) return String(t);
    } catch(e2){}
    return "";
}

function findVisibleTextNode(label, exact){
    var found = exact ? text(label).find() : textContains(label).find();
    if(!found) return null;
    for(var i=0;i<found.size();i++){
        var n = found.get(i);
        if(isVisible(n)) return n;
    }
    return null;
}

function findVisibleDescNode(label){
    var found = descContains(label).find();
    if(!found) return null;
    for(var i=0;i<found.size();i++){
        var n = found.get(i);
        if(isVisible(n)) return n;
    }
    return null;
}

function isTargetBookVisibleOnCurrentPage(){
    return !!(findVisibleTextNode(CONFIG.TARGET_BOOK, false) || findVisibleDescNode(CONFIG.TARGET_BOOK));
}

function isCollegeBookListPage(){
    var title = currentTopBarTitle();
    if(title && title.indexOf(CONFIG.TARGET_COLLEGE) >= 0) return true;
    var node = findVisibleTextNode(CONFIG.TARGET_COLLEGE, false);
    if(!node) return false;
    var b = node.bounds();
    return b.centerY() >= 120 && b.centerY() <= 330;
}

function tapReadTab(){
    // 底部导航文字在部分页面 bounds=[0,0][0,0]，直接点第一个 tab 更可靠。
    log("尝试切换到底部读书页");
    click(Math.floor(device.width * 0.10), device.height - 35);
    sleep(CONFIG.PAGE_WAIT);
}

function currentTopBarTitle(){
    var found = className("android.widget.TextView").find();
    var best = "";
    var bestScore = 999999;
    if(!found) return "";
    for(var i=0;i<found.size();i++){
        var n = found.get(i);
        if(!isVisible(n)) continue;
        var b = n.bounds();
        // 好策详情页顶部原生标题栏固定在状态栏下方，列表页不会在这里出现书名。
        if(b.centerY() < 130 || b.centerY() > 300) continue;
        if(b.centerX() < 120 || b.centerX() > device.width - 80) continue;
        var s = trimText(n.text());
        if(!s || s.length < 2) continue;
        if(s.indexOf("") >= 0 || s.indexOf("") >= 0 || s.indexOf("") >= 0) continue;
        // 缓存 WebView 里也可能有 y=130..300 的统计文本；真正标题通常在顶栏正中。
        var score = Math.abs(b.centerX() - device.width / 2) * 3 +
            Math.abs(b.centerY() - 208) * 2 -
            Math.min(b.width(), 900) / 50;
        if(score < bestScore){
            best = s;
            bestScore = score;
        }
    }
    return best;
}

function findVisibleBackButton(){
    var found = desc("返回").find();
    if(!found) return null;
    for(var i=0;i<found.size();i++){
        var n = found.get(i);
        if(!isVisible(n)) continue;
        var b = n.bounds();
        if(b.centerX() <= 170 && b.centerY() >= 120 && b.centerY() <= 310){
            return n;
        }
    }
    return null;
}

function isNonBookTopTitle(title){
    title = trimText(title);
    if(!title) return true;
    if(trimText(CONFIG.TARGET_COLLEGE) && title.indexOf(trimText(CONFIG.TARGET_COLLEGE)) >= 0) return true;
    if(title === CONFIG.TARGET_APP_NAME || title === "好策" || title === "首页" || title === "书单首页") return true;
    if(title === "读书" || title === "作业" || title === "刷题" || title === "考试" || title === "我的") return true;
    if(title.indexOf("今日阅读") >= 0 || title.indexOf("累计阅读") >= 0 || title.indexOf("累计字数") >= 0) return true;
    if(title.indexOf("完成/在读") >= 0 || title.indexOf("阅读时长") >= 0 || title === "字数") return true;
    if(title.indexOf("华中科技大学") >= 0 || title.indexOf("我的资料") >= 0 || title.indexOf("修改") >= 0) return true;
    if(title.indexOf("联系客服") >= 0 || title.indexOf("关于好策") >= 0 || title === "退出") return true;
    if(/^[\d.\s\/:：′'秒分钟万字]+$/.test(title)) return true;
    return false;
}

function isProbablyBookDetailTitle(title){
    title = trimText(title);
    if(!title) return false;
    if(isNonBookTopTitle(title)) return false;
    if(trimText(CONFIG.TARGET_BOOK) && title.indexOf(trimText(CONFIG.TARGET_BOOK)) >= 0) return true;
    if(title.length >= 4 && /[\u4e00-\u9fff]/.test(title)) return true;
    if(title.length >= 8 && /[A-Za-z]/.test(title)) return true;
    return false;
}

function isActiveBookDetailVisible(){
    var title = currentTopBarTitle();
    if(!title) return false;
    // 详情页有顶部返回按钮；学院列表里的缓存 WebView 不应被当成当前详情页。
    if(!findVisibleBackButton()) return false;
    if(isNonBookTopTitle(title)) return false;
    if(isBookDetailVisible()) return true;
    // 有些详情页滚动到中下部后，开始阅读/栏目标题会被 WebView 缓存成不可见；
    // 此时顶部原生标题栏仍是当前页面的可靠标识。
    return isProbablyBookDetailTitle(title);
}

function isActiveTargetBookDetail(){
    if(!isActiveBookDetailVisible()) return false;
    var title = currentTopBarTitle();
    if(title && title.indexOf(CONFIG.TARGET_BOOK) >= 0) return true;
    var target = findVisibleTextNode(CONFIG.TARGET_BOOK, false) || findVisibleDescNode(CONFIG.TARGET_BOOK);
    if(!target) return false;
    var b = target.bounds();
    return b.centerY() >= 130 && b.centerY() <= Math.floor(device.height * 0.45);
}

function leaveActiveBookDetailIfWrongTarget(){
    if(!isActiveBookDetailVisible()) return true;
    if(isActiveTargetBookDetail()) return true;

    log("当前图书详情不是目标书，返回图书列表。顶部标题=", currentTopBarTitle(), "目标=", CONFIG.TARGET_BOOK);
    for(var i=0;i<4;i++){
        back();
        sleep(CONFIG.PAGE_WAIT);
        if(isActiveTargetBookDetail()) return true;
        if(!isActiveBookDetailVisible()){
            log("已离开非目标图书详情页");
            return true;
        }
    }
    log("多次返回后仍停留在非目标图书详情页，顶部标题=", currentTopBarTitle());
    return false;
}

function waitForActiveTargetBookDetail(timeoutMs){
    var deadline = new Date().getTime() + timeoutMs;
    while(new Date().getTime() < deadline){
        if(isActiveTargetBookDetail()) return true;
        if(isActiveBookDetailVisible() && !isActiveTargetBookDetail()){
            log("已进入图书详情页，但不是目标书：", currentTopBarTitle());
            return false;
        }
        sleep(300);
    }
    return false;
}

function findVisibleSectionHeader(){
    var found = descContains(CONFIG.SECTION_TITLE).find();
    if(found){
        for(var i=0;i<found.size();i++){
            var n = found.get(i);
            if(!isVisible(n)) continue;
            var b = n.bounds();
            if(b.centerY() >= 300 && b.centerY() <= device.height - 80) return n;
        }
    }

    var texts = textContains(CONFIG.SECTION_TITLE).find();
    if(texts){
        for(var j=0;j<texts.size();j++){
            var t = texts.get(j);
            if(!isVisible(t)) continue;
            var tb = t.bounds();
            if(tb.centerY() >= 300 && tb.centerY() <= device.height - 80) return t;
        }
    }
    return null;
}

function isBookDetailVisible(){
    if(findVisibleSectionHeader()) return true;
    if(findVisibleTextNode("开始阅读", true)) return true;
    return false;
}

function isErrorPageVisible(){
    if(findVisibleTextNode("We're sorry", false)) return true;
    if(findVisibleTextNode("无法打开", false)) return true;
    return false;
}

function findVisibleJoinButton(){
    var textJoins = text("+加入").find();
    if(textJoins){
        for(var j=0;j<textJoins.size();j++){
            var join = textJoins.get(j);
            if(!isVisible(join)) continue;
            var b = join.bounds();
            // 只认详情页顶部的加入按钮，避免命中其他缓存页面里的隐藏文本。
            if(b.centerY() >= 650 && b.centerY() <= 1150 && b.centerX() >= device.width * 0.6){
                return join;
            }
        }
    }

    var joins = descContains("加入").find();
    if(joins){
        for(var i=0;i<joins.size();i++){
            var n = joins.get(i);
            if(!isVisible(n)) continue;
            var nb = n.bounds();
            if(nb.centerY() >= 650 && nb.centerY() <= 1150 && nb.centerX() >= device.width * 0.6){
                return n;
            }
        }
    }
    return null;
}

function isJoinRequiredVisible(){
    return !!findVisibleJoinButton();
}

function ensureTargetBookCanOpenQuiz(){
    if(!isActiveTargetBookDetail()) return;
    if(isJoinRequiredVisible()){
        log("目标图书尚未加入，按策略不点击加入，直接退出：", currentTopBarTitle());
        throw new Error("目标图书尚未加入，无法打开检测题：" + currentTopBarTitle());
    }
}

function sectionHeaderState(header){
    var s = nodeText(header);
    if(s.indexOf("") >= 0) return "collapsed";
    if(s.indexOf("") >= 0) return "expanded";
    return "unknown";
}

function ensureSectionExpanded(){
    var header = findVisibleSectionHeader();
    if(!header) return false;

    var rows = getVisibleQuizRows();
    if(rows.length > 0) return true;

    var state = sectionHeaderState(header);
    var b = header.bounds();
    if(state === "expanded"){
        log("栏目标题已展开但当前未露出检测行，继续滚动查找");
        return false;
    }
    if(state === "collapsed" || b.centerY() < device.height * 0.78){
        log("检测表格未显示，点击栏目标题展开，state=", state);
        // 好策 WebView 的 accessibility click 只会聚焦标题，真实坐标点击才会切换折叠状态。
        tapNode(header);
        sleep(CONFIG.PAGE_WAIT);
        rows = getVisibleQuizRows();
        if(rows.length > 0){
            log("检测表格已展开");
            return true;
        }
    }
    return false;
}

/** 第 3 步：图书详情页 → 把"学期计划与检测题"表格滚到可见 */
function scrollToSection(){
    log("→ 定位栏目：", CONFIG.SECTION_TITLE);
    if(isErrorPageVisible()){
        log("当前停在错误页，先返回图书详情页");
        back();
        sleep(CONFIG.PAGE_WAIT);
    }
    // 先回到详情页顶部，再向下搜索到真实 Week 行；不用隐藏的标题/按钮作准。
    dragToTop(5);
    sleep(500);
    for(var i=0;i<14;i++){
        var rows = getVisibleQuizRows();
        if(rows.length > 0){
            log("已定位到检测表格");
            return;
        }
        if(ensureSectionExpanded()){
            return;
        }
        dragToBottom(1);
        sleep(500);
    }
    throw new Error("未能定位到栏目：" + CONFIG.SECTION_TITLE);
}

/** 第 4 步：读取当前屏幕可见的 Week/检测行。 */
function getVisibleQuizRows(){
    var buttons = text(CONFIG.QUESTION_BTN_KEY).find();
    var weekNodes = textContains("Week").find();
    var weeks = [];
    var buttonCandidates = [];
    var rows = [];
    var minY = 320;
    var maxY = device.height - 40;

    if(weekNodes){
        for(var i=0;i<weekNodes.size();i++){
            var w = weekNodes.get(i);
            if(!isVisible(w)) continue;
            var wt = String(w.text() || "");
            if(!/^Week\d+/.test(wt)) continue;
            var wb = w.bounds();
            var wy = wb.centerY();
            if(wy < minY || wy > maxY) continue;
            weeks.push({ text: wt, y: wb.centerY() });
        }
    }

    if(buttons){
        for(var j=0;j<buttons.size();j++){
            var btn = buttons.get(j);
            if(!isVisible(btn)) continue;
            var bb = btn.bounds();
            var by = bb.centerY();
            if(bb.centerX() < device.width * 0.75) continue;
            if(by < minY || by > maxY) continue;
            buttonCandidates.push({ x: bb.centerX(), y: by });
        }
    }

    buttonCandidates.sort(function(a,b){ return a.y-b.y; });
    var buttonsDedup = [];
    for(var k=0;k<buttonCandidates.length;k++){
        if(buttonsDedup.length === 0 || Math.abs(buttonsDedup[buttonsDedup.length-1].y - buttonCandidates[k].y) > 28){
            buttonsDedup.push(buttonCandidates[k]);
        }
    }

    weeks.sort(function(a,b){ return a.y-b.y; });
    for(var bi=0;bi<buttonsDedup.length;bi++){
        var cand = buttonsDedup[bi];
        var nearest = null;
        var bestDy = 999999;
        for(var wi=0;wi<weeks.length;wi++){
            var dy = Math.abs(weeks[wi].y - cand.y);
            if(dy < bestDy){
                bestDy = dy;
                nearest = weeks[wi];
            }
        }
        // 排除表头里的"检测"：它位于第一行 Week 文本上方，不能当作可点击检测按钮。
        if(nearest && bestDy <= 80 && cand.y >= nearest.y - 45){
            rows.push({ week: nearest.text, x: cand.x, y: cand.y });
        }
    }

    if(rows.length === 0 && buttonsDedup.length > 1){
        // 无法读取 Week 文本时，跳过最上方表头"检测"，按坐标行处理。
        for(var ri=1;ri<buttonsDedup.length;ri++){
            rows.push({ week: "row@" + Math.round(buttonsDedup[ri].y), x: buttonsDedup[ri].x, y: buttonsDedup[ri].y });
        }
    }

    rows.sort(function(a,b){ return a.y-b.y; });
    var names = [];
    for(var nk=0;nk<rows.length;nk++) names.push(rows[nk].week + "@" + Math.round(rows[nk].y));
    log("当前可见检测行：", names.join(", "), "weeks=", weeks.length, "buttons=", buttonsDedup.length);
    return rows;
}

function visibleWeekSignature(rows){
    var names = [];
    for(var i=0;i<rows.length;i++) names.push(rows[i].week);
    return names.join("|");
}

function weekKey(weekText){
    var s = String(weekText || "");
    for(var n=20;n>=1;n--){
        if(s.indexOf("Week" + n) >= 0){
            return "W" + n;
        }
    }
    return s;
}

function submitCurrentAnswer(){
    let submit = text("完成编辑").findOne(1200) || text("完成发布").findOne(1200);
    if(!submit){
        // 部分题目内容较长或键盘状态异常时，按钮需要向下滚动后才暴露。
        dragToBottom(1);
        submit = text("完成编辑").findOne(1500) || text("完成发布").findOne(1500);
    }
    if(!submit){
        log("⚠ 未找到完成编辑/完成发布按钮");
        return false;
    }
    var b = submit.bounds();
    log("点击提交按钮：", submit.text(), b.centerX(), b.centerY());
    click(b.centerX(), b.centerY());
    sleep(CONFIG.PAGE_WAIT * 2);
    return true;
}

function safeEnabled(node){
    try { return !!node.enabled(); } catch(e){ return false; }
}

function collectInputCandidates(){
    var candidates = [];
    function add(found, source){
        if(!found) return;
        for(var i=0;i<found.size();i++){
            var n = found.get(i);
            if(!isVisible(n)) continue;
            var b = n.bounds();
            candidates.push({
                node: n,
                source: source,
                enabled: safeEnabled(n),
                top: b.top,
                bottom: b.bottom,
                text: String(n.text() || ""),
            });
        }
    }
    try { add(className("android.widget.EditText").find(), "className"); } catch(e1){}
    try { add(classNameContains("EditText").find(), "classNameContains"); } catch(e2){}
    try { add(id("textarea").find(), "id(textarea)"); } catch(e3){}
    return candidates;
}

function logInputCandidates(){
    var candidates = collectInputCandidates();
    log("输入框候选数量：", candidates.length);
    for(var i=0;i<candidates.length && i<6;i++){
        var c = candidates[i];
        log("候选", i, c.source, "enabled=", c.enabled, "top=", c.top, "bottom=", c.bottom, "textLen=", c.text.length);
    }
}

function findAnswerInput(){
    var candidates = collectInputCandidates();
    if(candidates.length === 0) return null;

    var enabled = [];
    for(var i=0;i<candidates.length;i++){
        // 跳过上方只读题目框；答案框在页面中部以下。
        if(candidates[i].enabled && candidates[i].bottom > device.height * 0.45) enabled.push(candidates[i]);
    }
    if(enabled.length > 0) return enabled[enabled.length - 1].node;

    // 如果 enabled 状态读取不到，取遍历顺序最后的可见 textarea；顶层活动 WebView 通常最后出现。
    return candidates[candidates.length - 1].node;
}

function waitForAnswerInput(timeoutMs){
    var deadline = new Date().getTime() + timeoutMs;
    while(new Date().getTime() < deadline){
        var input = findAnswerInput();
        if(input) return input;
        sleep(300);
    }
    logInputCandidates();
    return null;
}

function tapQuestionCard(card){
    var b = card.bounds();
    // 好策 WebView 对 accessibility .click() 会出现只聚焦不跳转，必须使用真实坐标点击。
    var tapY = b.top + Math.min(110, Math.max(30, Math.floor(b.height() / 2)));
    var points = [
        { x: Math.min(device.width - 70, b.right - 75), y: tapY },
        { x: b.centerX(), y: b.centerY() },
        { x: Math.min(device.width - 110, b.right - 130), y: b.centerY() },
    ];
    for(var i=0;i<points.length;i++){
        log("尝试坐标打开题目：", points[i].x, points[i].y);
        click(points[i].x, points[i].y);
        sleep(CONFIG.PAGE_WAIT);
        if(text("完成编辑").findOne(500) || text("完成发布").findOne(500) || text("任务").findOne(500)){
            return true;
        }
    }
    return false;
}

function returnToBookFromQuiz(){
    if(text("完成编辑").findOne(700) || text("完成发布").findOne(700)){
        log("从答题编辑页返回检测列表");
        back();
        sleep(CONFIG.PAGE_WAIT);
    }
    if(descContains(CONFIG.QUESTION_CARD_KEY).findOne(1500)){
        log("从检测列表返回图书详情页");
        back();
        sleep(CONFIG.PAGE_WAIT);
    }
}

/** 第 5 步：逐屏处理所有 Week。 */
function processAllQuizRows(){
    var done = {};
    var processed = 0;
    var idle = 0;
    var lastSig = "";

    scrollToSection();
    while(idle < 4){
        var rows = getVisibleQuizRows();
        var target = null;
        for(var i=0;i<rows.length;i++){
            var rowKey = weekKey(rows[i].week);
            if(!done[rowKey]){
                target = rows[i];
                break;
            }
        }

        if(target){
            done[weekKey(target.week)] = true;
            processed++;
            log("──── 处理", target.week, "累计", processed, "────");
            click(target.x, target.y);
            sleep(CONFIG.PAGE_WAIT);
            try {
                processOneQuiz();
            } catch(e){
                log("processOneQuiz 异常：", e.message);
                back(); sleep(500); back(); sleep(500);
            }
            scrollToSection();
            idle = 0;
            lastSig = "";
            continue;
        }

        var sig = visibleWeekSignature(rows);
        var states = [];
        for(var si=0;si<rows.length;si++){
            var stateKey = weekKey(rows[si].week);
            states.push(rows[si].week + ":" + stateKey + "=" + (done[stateKey] ? "done" : "new"));
        }
        if(states.length) log("无新 Week 明细：", states.join(", "));
        if(rows.length === 0) idle++;
        else if(sig && sig === lastSig) idle++;
        else idle = 0;
        lastSig = sig;
        log("当前屏幕无新 Week，向下翻页，idle=", idle);
        dragToBottom(1);
        sleep(CONFIG.SHORT_WAIT);
    }

    return processed;
}

/**
 * 第 6 步：在 Week 检测页 → 点开题目卡片 → 答题 → 提交 → 返回
 *  注意：每个 Week 通常只有 1 张题目卡片 (含 N 道选答题，任选 1 题)
 */
function processOneQuiz(){
    sleep(CONFIG.PAGE_WAIT);
    // 找题目卡片（含完整题目文本的 clickable 容器）
    const card = descContains(CONFIG.QUESTION_CARD_KEY).clickable(true).findOne(8000);
    if(!card){
        log("⚠ 该 Week 未找到题目卡片，跳过");
        if(isErrorPageVisible()){
            log("检测页打开为错误页，执行返回");
            back(); sleep(CONFIG.PAGE_WAIT);
        } else if(isBookDetailVisible()){
            log("仍在图书详情页，不执行返回");
        } else {
            log("当前不在图书详情页，执行返回");
            back(); sleep(CONFIG.PAGE_WAIT);
        }
        return;
    }
    const fullQuestion = card.desc();
    log("题目：", fullQuestion.substring(0, 100) + "...");

    // 进入答题页
    tapQuestionCard(card);

    // 取可写的 EditText（enabled=true）
    const inputNode = waitForAnswerInput(CONFIG.UI_TIMEOUT);
    if(!inputNode){
        log("⚠ 未找到答题输入框，回退");
        returnToBookFromQuiz();
        return;
    }

    const existing = (inputNode.text() || "").trim();
    if(CONFIG.SKIP_IF_ANSWERED && existing.length >= CONFIG.MIN_ANSWERED_LEN){
        log("✓ 答题框已有内容 (" + existing.length + " 字)");
        if(CONFIG.DRY_RUN){
            log("DRY_RUN=true，已有内容不提交");
        } else {
            log("正式模式：点击完成编辑，确保答案已提交");
            submitCurrentAnswer();
        }
        returnToBookFromQuiz();
        return;
    }

    // 调 LLM
    const answer = askLLM(fullQuestion);
    if(!answer){
        log("⚠ LLM 失败，跳过本题");
        returnToBookFromQuiz();
        return;
    }
    log("AI 答案：", answer.substring(0, 120) + "...");

    // 填入输入框
    try { inputNode.setText(answer); } catch(e){
        tapNode(inputNode); sleep(300);
        setText(answer);
    }
    sleep(CONFIG.SHORT_WAIT);

    if(CONFIG.DRY_RUN){
        log("DRY_RUN=true，跳过点击完成编辑");
        returnToBookFromQuiz();
        return;
    }

    submitCurrentAnswer();

    // 返回到图书详情页中“学期计划与检测题”
    returnToBookFromQuiz();
}

/* -------------------------------------------------------------------------- */
/*  5. 主流程                                                                 */
/* -------------------------------------------------------------------------- */
function main(){
    try { files.remove(CONFIG.LOG_FILE); } catch(e){}
    device.keepScreenOn(60 * 60 * 1000);

    loadUserConfig();
    showConfigUi();

    if(!CONFIG.API_KEY || CONFIG.API_KEY.indexOf("REPLACE") >= 0){
        toast("请先在配置界面中填入 API_KEY"); exit();
    }
    if(!trimText(CONFIG.TARGET_BOOK)){
        toast("请先在配置界面中填入书籍名称"); exit();
    }
    log("当前配置：book=", CONFIG.TARGET_BOOK, "model=", CONFIG.MODEL, "api=", CONFIG.API_URL);

    toast("好策自动答题启动…");
    launchApp();

    // 允许从答题页、检测页或图书详情页直接重跑。
    if(text("完成编辑").findOne(1500) || text("完成发布").findOne(1500)){
        log("检测到当前在答题编辑页，先返回检测页");
        back(); sleep(CONFIG.PAGE_WAIT);
    }
    if(descContains(CONFIG.QUESTION_CARD_KEY).findOne(1500)){
        log("检测到当前在检测题列表页，先返回图书详情页");
        back(); sleep(CONFIG.PAGE_WAIT);
    }
    if(isErrorPageVisible()){
        log("检测到当前在错误页，先返回图书详情页");
        back(); sleep(CONFIG.PAGE_WAIT);
    }

    if(isActiveTargetBookDetail()){
        log("已在目标图书详情页，跳过首页导航：", currentTopBarTitle());
    } else if(isActiveBookDetailVisible()){
        log("当前在非目标图书详情页，重新导航到目标书：", currentTopBarTitle());
        if(!leaveActiveBookDetailIfWrongTarget()){
            throw new Error("无法离开当前非目标图书详情页：" + currentTopBarTitle());
        }
        if(isTargetBookVisibleOnCurrentPage()){
            log("返回后已在学院图书列表页，跳过学院入口");
            gotoBook();
        } else {
            gotoCollege();
            gotoBook();
        }
    } else if(isTargetBookVisibleOnCurrentPage() || isCollegeBookListPage()){
        log("已在学院图书列表页，跳过学院入口");
        gotoBook();
    } else {
        gotoCollege();
        gotoBook();
    }

    ensureTargetBookCanOpenQuiz();

    const count = processAllQuizRows();
    if(count === 0){
        toast("没有发现任何检测按钮，结束");
        log("没有处理任何 Week");
        return;
    }

    toast("✅ 全部 Week 检测完成，共处理 " + count + " 个");
    log("脚本结束，共处理", count, "个 Week");
}

/* -------------------------------------------------------------------------- */
/*  6. 顶层兜底                                                               */
/* -------------------------------------------------------------------------- */
try { main(); } catch(err){
    log("【致命错误】", err);
    console.error("【致命错误】" + err);
    toast("脚本异常退出：" + err.message);
}
