"""
值班水手英语场景题库（90 题）逐句中文翻译 + 英中双语核心关键词标注
标记语法：[[关键词]] -> 前端渲染为重点高亮色，方便英中逐词对照记忆。
"""

# S1（第一说话人）全部 61 条独立句：原文 -> (英文高亮版, 中文高亮版)
S1_TRANS = {
    "Fishing gear ahead of us, hand steering.": (
        "[[Fishing gear]] [[ahead]] of us, [[hand steering]].",
        "我们[[前方]]发现[[渔具]]，转[[手操舵]]。",
    ),
    "Fishing boat ahead of us, hand steering.": (
        "[[Fishing boat]] [[ahead]] of us, [[hand steering]].",
        "我们[[前方]]发现[[渔船]]，转[[手操舵]]。",
    ),
    "Fishing gear/boat ahead of us, hand steering!": (
        "[[Fishing gear/boat]] [[ahead]] of us, [[hand steering]]!",
        "我们[[前方]]发现[[渔具/渔船]]，转[[手操舵]]！",
    ),
    "Port twenty.": (
        "[[Port]] [[twenty]].",
        "[[左舵]] [[20]]。",
    ),
    "Hard-a-port.": (
        "[[Hard-a-port]].",
        "[[左满舵]]。",
    ),
    "Hard-a-starboard.": (
        "[[Hard-a-starboard]].",
        "[[右满舵]]。",
    ),
    "Midships.": (
        "[[Midships]].",
        "[[正舵]]（舵回中）。",
    ),
    "Starboard ten.": (
        "[[Starboard]] [[ten]].",
        "[[右舵]] [[10]]。",
    ),
    "Starboard five.": (
        "[[Starboard]] [[five]].",
        "[[右舵]] [[5]]。",
    ),
    "Ease to five.": (
        "[[Ease to]] [[five]].",
        "[[回舵到]] [[5]]。",
    ),
    "Course 120.": (
        "[[Course]] [[120]].",
        "[[航向]] [[120]]（逐位读 one two zero）。",
    ),
    "Steady as she goes.": (
        "[[Steady as she goes]].",
        "[[把定当前航向]]。",
    ),
    "What is the course?": (
        "What is the [[course]]?",
        "现在的[[航向]]是多少？",
    ),
    "Rig the pilot ladder on port side 2 meters above water.": (
        "[[Rig]] the [[pilot ladder]] on [[port side]] [[2 meters above water]].",
        "在[[左舷]][[距水面 2 米]]处[[放好]][[引水梯]]。",
    ),
    "Please rig the pilot ladder on port side 1 meter above water.": (
        "Please [[rig]] the [[pilot ladder]] on [[port side]] [[1 meter above water]].",
        "请在[[左舷]][[距水面 1 米]]处[[放好]][[引水梯]]。",
    ),
    "Stand by starboard anchor.": (
        "[[Stand by]] [[starboard anchor]].",
        "[[备好]][[右锚]]。",
    ),
    "Let go port anchor.": (
        "[[Let go]] [[port anchor]].",
        "[[抛]][[左锚]]。",
    ),
    "Are fenders on the berth?": (
        "Are [[fenders]] on the [[berth]]?",
        "[[碰垫]]放在[[泊位]]上了吗？",
    ),
    "Have the fenders ready?": (
        "Have the [[fenders]] [[ready]]?",
        "[[碰垫]][[准备好]]了吗？",
    ),
    "Hoist the anchor ball!": (
        "[[Hoist]] the [[anchor ball]]!",
        "[[升起]][[锚球]]！",
    ),
    "Heave in easy.": (
        "[[Heave in]] [[easy]].",
        "[[慢慢]][[绞进缆绳]]。",
    ),
    "Make fast the tug forward!": (
        "[[Make fast]] the [[tug]] [[forward]]!",
        "在[[船首]][[挽牢]][[拖船]]！",
    ),
    "Man overboard! Keep the man in sight!": (
        "[[Man overboard]]! [[Keep the man in sight]]!",
        "[[人员落水]]！[[保持落水人员在视线内]]！",
    ),
    "What time is it?": (
        "What [[time]] is it?",
        "现在[[几点]]了？",
    ),
    "Please open your baggage.": (
        "Please [[open]] your [[baggage]].",
        "请[[打开]]你的[[行李]]。",
    ),
    "Are you the chief engineer?": (
        "Are you the [[chief engineer]]?",
        "你是[[轮机长]]吗？",
    ),
    "Are you the second engineer?": (
        "Are you the [[second engineer]]?",
        "你是[[大管轮]]吗？",
    ),
    "Are you the carpenter?": (
        "Are you the [[carpenter]]?",
        "你是[[木匠]]吗？",
    ),
    "Are you the second officer?": (
        "Are you the [[second officer]]?",
        "你是[[二副]]吗？",
    ),
    "Are you the third officer?": (
        "Are you the [[third officer]]?",
        "你是[[三副]]吗？",
    ),
    "Are you the fourth engineer?": (
        "Are you the [[fourth engineer]]?",
        "你是[[三管轮]]吗？",
    ),
    "Are you the bosun?": (
        "Are you the [[bosun]]?",
        "你是[[水手长]]吗？",
    ),
    "Good morning.": (
        "Good morning.",
        "早上好（无职位词，听第二句称呼）。",
    ),
    "Where can I find the master?": (
        "[[Where]] can I find the [[master]]?",
        "我在[[哪儿]]能找到[[船长]]？",
    ),
    "Where is the chief officer?": (
        "[[Where]] is the [[chief officer]]?",
        "[[大副]]在[[哪里]]？",
    ),
    "Who are you looking for?": (
        "Who are you [[looking for]]?",
        "你在[[找]]谁？",
    ),
    "Excuse me. Who are you looking for?": (
        "Excuse me. Who are you [[looking for]]?",
        "打扰一下，你在[[找]]谁？",
    ),
    "Can I see your ID card?": (
        "Can I see your [[ID card]]?",
        "我可以看一下你的[[身份证件]]吗？",
    ),
    "Please sign your name on the visitor log.": (
        "Please [[sign your name]] on the [[visitor log]].",
        "请在[[访客记录簿]]上[[签名]]。",
    ),
    "Please sign your name here.": (
        "Please [[sign your name]] here.",
        "请在这里[[签名]]。",
    ),
    "What can I do for you?": (
        "What can I do for you?",
        "请问有什么可以帮您？（梯口礼貌问候）",
    ),
    "Good morning, sir.": (
        "Good morning, sir.",
        "早上好，先生。",
    ),
    "How is the chain leading?": (
        "How is the [[chain]] [[leading]]?",
        "[[锚链]][[走向]]如何？",
    ),
    "How many shackles in water?": (
        "How many [[shackles]] [[in water]]?",
        "有几[[节锚链]][[在水中]]？",
    ),
    "How many shackles are left?": (
        "How many [[shackles]] are [[left]]?",
        "还[[剩下]]几[[节锚链]]？",
    ),
    "Stand by both anchors for letting go.": (
        "[[Stand by]] [[both anchors]] for [[letting go]].",
        "[[备好]][[双锚]]准备[[抛锚]]。",
    ),
    "Stand by port anchor for letting go.": (
        "[[Stand by]] [[port anchor]] for [[letting go]].",
        "[[备好]][[左锚]]准备[[抛锚]]。",
    ),
    "Put the windlass in gear.": (
        "Put the [[windlass]] [[in gear]].",
        "把[[起锚机]][[合上离合器]]。",
    ),
    "Is it brought up?": (
        "Is it [[brought up]]?",
        "锚已经[[抓底/受力]]了吗？",
    ),
    "Single up forward.": (
        "[[Single up]] [[forward]].",
        "[[船首]][[解成单绑]]。",
    ),
    "Stand by the head lines for letting go.": (
        "[[Stand by]] the [[head lines]] for [[letting go]].",
        "[[准备好]][[解]][[头缆]]。",
    ),
    "What is the ship's name?": (
        "What is the [[ship's name]]?",
        "请问[[船名]]叫什么？",
    ),
    "What is the date today?": (
        "What is the [[date]] today?",
        "今天是几月几号（[[日期]]）？",
    ),
    "What day is today?": (
        "What [[day]] is today?",
        "今天是[[星期几]]？",
    ),
    "Excuse me, may I see your chief / second / third officer?": (
        "Excuse me, may I see your [[chief / second / third officer]]?",
        "打扰一下，我能见一下你们的[[大副 / 二副 / 三副]]吗？",
    ),
    "Where is the chief officer's cabin?": (
        "Where is the [[chief officer's]] [[cabin]]?",
        "[[大副]]的[[房间/舱室]]在哪里？",
    ),
    "Where is the galley?": (
        "Where is the [[galley]]?",
        "[[船上厨房]]在哪里？",
    ),
    "How is the visibility?": (
        "How is the [[visibility]]?",
        "现在的[[能见度]]怎么样？",
    ),
    "What is the speed?": (
        "What is the [[speed]]?",
        "现在的[[航速]]是多少？",
    ),
    "Follow me sir, this way please.": (
        "[[Follow me]] sir, [[this way]] please.",
        "先生请[[跟我来]]，[[这边]]请。",
    ),
    "Good evening, sir. What would you like?": (
        "Good evening, sir. What would you like?",
        "晚上好先生，请问您想点些什么？",
    ),
}

# S2（第二说话人）全部 63 条独立句：原文 -> (英文高亮版, 中文高亮版)
S2_TRANS = {
    "Yes sir, hand steering.": (
        "Yes sir, [[hand steering]].",
        "收到长官，[[手操舵]]。",
    ),
    "Port twenty, wheel port twenty, sir.": (
        "[[Port twenty]], wheel port twenty, sir.",
        "[[左舵 20]]，舵已左 20，长官。",
    ),
    "Hard-a-port, wheel hard-a-port, sir.": (
        "[[Hard-a-port]], wheel hard-a-port, sir.",
        "[[左满舵]]，舵已左满，长官。",
    ),
    "Hard-a-starboard, wheel hard-a-starboard, sir.": (
        "[[Hard-a-starboard]], wheel hard-a-starboard, sir.",
        "[[右满舵]]，舵已右满，长官。",
    ),
    "Midships, wheel midships, sir.": (
        "[[Midships]], wheel midships, sir.",
        "[[正舵]]，舵已回中，长官。",
    ),
    "Starboard ten, wheel starboard ten, sir.": (
        "[[Starboard ten]], wheel starboard ten, sir.",
        "[[右舵 10]]，舵已右 10，长官。",
    ),
    "Starboard five, wheel starboard five, sir.": (
        "[[Starboard five]], wheel starboard five, sir.",
        "[[右舵 5]]，舵已右 5，长官。",
    ),
    "Ease to five, sir.": (
        "[[Ease to five]], sir.",
        "[[回舵到 5]]，长官。",
    ),
    "Course 120, sir.": (
        "[[Course]] [[120]], sir.",
        "[[航向]] [[120]]，长官。",
    ),
    "Steady on 027, sir.": (
        "[[Steady on]] [[027]], sir.",
        "[[把定航向]] [[027]]，长官。",
    ),
    "Steady on 225, sir.": (
        "[[Steady on]] [[225]], sir.",
        "[[把定航向]] [[225]]，长官。",
    ),
    "Compass course is 335.": (
        "[[Compass course]] is [[335]].",
        "[[磁罗经航向]]是 [[335]]。",
    ),
    "GYRO course is 125.": (
        "[[GYRO course]] is [[125]].",
        "[[电罗经航向]]是 [[125]]。",
    ),
    "Yes sir, rig the pilot ladder on port side 2 meters above water.": (
        "Yes sir, rig the [[pilot ladder]] on [[port side]] [[2 meters above water]].",
        "收到长官，在[[左舷]][[距水面 2 米]]处放好[[引水梯]]。",
    ),
    "Roger, sir.": (
        "[[Roger]], sir.",
        "[[收到]]，长官（无信息内容，马上换第一句抓）。",
    ),
    "Starboard anchor is ready.": (
        "[[Starboard anchor]] is [[ready]].",
        "[[右锚]]已[[准备好]]。",
    ),
    "Copy that. Let go port anchor.": (
        "Copy that. [[Let go]] [[port anchor]].",
        "收到，[[抛]][[左锚]]。",
    ),
    "Yes, fenders are on the berth.": (
        "Yes, [[fenders]] are [[on the berth]].",
        "是的，[[碰垫]]已经放在[[泊位上]]。",
    ),
    "Fenders are ready, sir.": (
        "[[Fenders]] are [[ready]], sir.",
        "[[碰垫]]已[[准备好]]，长官。",
    ),
    "Anchor ball is hoisted, sir!": (
        "[[Anchor ball]] is [[hoisted]], sir!",
        "[[锚球]]已[[升起]]，长官！",
    ),
    "Copy that, heave in easy.": (
        "Copy that, [[heave in]] [[easy]].",
        "收到，[[慢慢]][[绞进缆绳]]。",
    ),
    "Copy that. Make fast the tug forward!": (
        "Copy that. [[Make fast]] the [[tug]] [[forward]]!",
        "收到，在[[船首]][[挽牢]][[拖船]]！",
    ),
    "Yes, sir! Keep the man in sight!": (
        "Yes, sir! [[Keep the man in sight]]!",
        "收到长官！[[保持落水人员在视线内]]！",
    ),
    "It's 7 o'clock.": (
        "It's [[7 o'clock]].",
        "现在是 [[7 点钟]]。",
    ),
    "OK.": (
        "OK.",
        "好的（无信息内容）。",
    ),
    "No, I am the second engineer.": (
        "No, I am the [[second engineer]].",
        "不是，我是[[大管轮]]。",
    ),
    "No, I am the chief engineer.": (
        "No, I am the [[chief engineer]].",
        "不是，我是[[轮机长]]。",
    ),
    "No, I am the ordinary seaman.": (
        "No, I am the [[ordinary seaman]].",
        "不是，我是[[二水]]（普通水手）。",
    ),
    "Yes, I am.": (
        "[[Yes, I am]].",
        "[[是的，我就是]]（无职位词，立刻回第一句抓！）。",
    ),
    "No, I am the third engineer.": (
        "No, I am the [[third engineer]].",
        "不是，我是[[二管轮]]。",
    ),
    "No, I am an able seaman.": (
        "No, I am an [[able seaman]].",
        "不是，我是[[一水]]（值班水手）。",
    ),
    "No, I am the cadet.": (
        "No, I am the [[cadet]].",
        "不是，我是[[实习生]]。",
    ),
    "Good morning, third officer.": (
        "Good morning, [[third officer]].",
        "早上好，[[三副]]。",
    ),
    "On the bridge.": (
        "[[On the bridge]].",
        "在[[驾驶台]]。",
    ),
    "He is in his cabin.": (
        "He is [[in his cabin]].",
        "他在[[他的舱室/房间里]]。",
    ),
    "I want to see your captain.": (
        "I want to see your [[captain]].",
        "我想见你们的[[船长]]。",
    ),
    "Chief officer.": (
        "[[Chief officer]].",
        "找[[大副]]。",
    ),
    "Yes, here you are.": (
        "Yes, here you are.",
        "好的，给你。",
    ),
    "I am the immigration officer, I want to see your captain.": (
        "I am the [[immigration officer]], I want to see your [[captain]].",
        "我是[[移民局官员]]，我想见你们[[船长]]。",
    ),
    "I am the customs officer, I want to see your captain.": (
        "I am the [[customs officer]], I want to see your [[captain]].",
        "我是[[海关官员]]，我想见你们[[船长]]。",
    ),
    "I am the quarantine officer, I want to see your captain.": (
        "I am the [[quarantine officer]], I want to see your [[captain]].",
        "我是[[检疫官员]]，我想见你们[[船长]]。",
    ),
    "I am the PSC officer, I want to see your captain.": (
        "I am the [[PSC officer]], I want to see your [[captain]].",
        "我是 [[PSC 检查官]]，我想见你们[[船长]]。",
    ),
    "I am the agent, I want to see your captain.": (
        "I am the [[agent]], I want to see your [[captain]].",
        "我是[[船舶代理]]，我想见你们[[船长]]。",
    ),
    "Good morning, I am the foreman.": (
        "Good morning, I am the [[foreman]].",
        "早上好，我是[[工头]]。",
    ),
    "Leading nine o'clock.": (
        "Leading [[nine o'clock]].",
        "锚链指向[[九点钟方向]]。",
    ),
    "6 shackles in water, sir.": (
        "[[6 shackles]] in water, sir.",
        "有 [[6 节锚链]]在水中，长官。",
    ),
    "4 shackles are left.": (
        "[[4 shackles]] are left.",
        "还剩 [[4 节锚链]]。",
    ),
    "Both anchors stand by, sir.": (
        "[[Both anchors]] [[stand by]], sir.",
        "[[双锚]]已[[备好]]，长官。",
    ),
    "Port anchor is ready, sir.": (
        "[[Port anchor]] is [[ready]], sir.",
        "[[左锚]]已[[准备好]]，长官。",
    ),
    "Windlass in gear, sir.": (
        "[[Windlass]] [[in gear]], sir.",
        "[[起锚机]]已[[合上离合器]]，长官。",
    ),
    "Yes. The anchor is brought up.": (
        "Yes. The anchor is [[brought up]].",
        "是的，锚已经[[抓底/受力]]了。",
    ),
    "Copy that, single up forward.": (
        "Copy that, [[single up]] [[forward]].",
        "收到，[[船首]][[解成单绑]]。",
    ),
    "Copy that stand by head lines for letting go.": (
        "Copy that stand by [[head lines]] for [[letting go]].",
        "收到，准备好[[解]][[头缆]]。",
    ),
    "The ship's name is HuangHe.": (
        "The ship's name is [[HuangHe]].",
        "船名是[[黄河号（HuangHe）]]。",
    ),
    "It's the second of May.": (
        "It's the [[second of May]].",
        "今天是[[五月二号]]。",
    ),
    "It's Thursday.": (
        "It's [[Thursday]].",
        "今天是[[星期四]]。",
    ),
    "OK, follow me / I will call him for you.": (
        "OK, [[follow me]] / I will [[call him]] for you.",
        "好的，[[跟我来]] / 我去帮你[[叫他]]。",
    ),
    "Upstairs, please. It's on the fourth floor.": (
        "[[Upstairs]], please. It's on the [[fourth floor]].",
        "请[[上楼]]，在[[四楼]]。",
    ),
    "Upstairs, please. It's on the second floor.": (
        "[[Upstairs]], please. It's on the [[second floor]].",
        "请[[上楼]]，在[[二楼]]。",
    ),
    "The visibility is poor now.": (
        "The [[visibility]] is [[poor]] now.",
        "现在[[能见度]][[很差]]。",
    ),
    "It's 11 knots.": (
        "It's [[11 knots]].",
        "航速是 [[11 节]]。",
    ),
    "Thank you.": (
        "Thank you.",
        "谢谢你。",
    ),
    "Yes. Coffee with milk. May I take a look at your menu, please.": (
        "Yes. [[Coffee]] with milk. May I take a look at your [[menu]], please.",
        "好的，一杯加奶[[咖啡]]。能给我看一下[[菜单]]吗？",
    ),
}

# Q（考官问句）全部 50 条独立句：原文 -> 中文高亮版（[[...]] 对应紫底触发词）
Q_TRANS = {
    "What was found?": "前方[[发现]]了什么？",
    "What is the steering mode?": "当前的[[操舵模式]]是什么？",
    "What is the order?": "下达的[[指令]]是什么？",
    "What is the rudder order?": "下达的[[舵令]]是什么？",
    "What course is steady?": "把定的是什么[[航向]]？",
    "What is the course?": "现在的[[航向]]是多少？",
    "Which side will the pilot ladder to be rigged?": "引水梯将放在[[哪一舷]]？",
    "How to rig the pilot ladder?": "引水梯要[[怎么放]]（舷侧+米数）？",
    "Which anchor is ready?": "[[哪一只锚]]准备好了？",
    "What are they doing?": "他们正在[[做什么]]？",
    "Where are the fenders?": "碰垫在[[哪里]]？",
    "What are they talking about?": "他们正在[[谈论什么]]？",
    "What are ready?": "[[什么]][[准备好]]了？",
    "What is hoisted?": "[[升起]]了什么？",
    "What happened?": "[[发生什么事]]了？",
    "What should the second speaker do?": "第二说话人[[应该做什么]]？",
    "What's the time?": "现在[[几点]]（时间）？",
    "Who is the second speaker?": "[[第二说话人]]是谁？",
    "Who is the first speaker?": "[[第一说话人]]是谁？",
    "Where is the master?": "船长在[[哪里]]？",
    "Where is the chief officer?": "大副在[[哪里]]？",
    "Who does the visitor want to see?": "访客[[想见谁]]？",
    "Who is the man looking for?": "这个人在[[找谁]]？",
    "What should be shown?": "应该[[出示]]什么证件？",
    "What is the duty crew checking?": "值班船员正在[[检查]]什么？",
    "What is the crew doing?": "[[船员正在做什么]]？",
    "What should the visitor do?": "[[访客应该做什么]]？",
    "Who is the visitor / second speaker?": "[[来访者 / 第二说话人]]是谁？",
    "Who does the immigration officer want to see?": "移民局官员[[想见谁]]？",
    "Who does the customs officer want to see?": "海关官员[[想见谁]]？",
    "Who does the quarantine officer want to see?": "检疫官员[[想见谁]]？",
    "Who does the PSC officer want to see?": "PSC 检查官[[想见谁]]？",
    "Who does the agent want to see?": "船舶代理[[想见谁]]？",
    "How is the chain leading?": "锚链走向[[如何]]？",
    "How many shackles in water?": "有[[多少]]节锚链在水中？",
    "How many shackles are left?": "还剩[[多少]]节锚链？",
    "What is the state of the anchor?": "锚的[[状态]]是什么？",
    "Which lines will be let go?": "要解[[哪几根缆绳]]？",
    "What is the ship's name?": "这艘船的[[船名]]是什么？",
    "What is the date they are talking?": "他们谈论的是什么[[日期]]？",
    "What day are they talking?": "他们谈论的是[[星期几]]？",
    "Who does the first speaker want to see?": "[[第一说话人]]想见谁？",
    "Which floor is the galley on?": "厨房在[[哪一层]]？",
    "What is the speed?": "现在的[[航速]]是多少？",
    "Where does this conversation probably take place?": "这段对话可能[[发生在哪里]]？",
    "What is she doing?": "[[她]]正在做什么？",
    "What is he doing?": "[[他]]正在做什么？",
    "What's happening on the vessel?": "这艘[[船]]上发生了什么？",
    "What is the seaman doing?": "这名[[水手]]正在做什么？",
    "What are the crew doing?": "[[船员们]]正在做什么？",
}
