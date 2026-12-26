// Keys are stable curriculum ids. The first entry is the default route for the section.
const routes = {
  '8u-1-1':'measure unit', '8u-1-2':'frame', '8u-1-3':'speed graph', '8u-1-4':'ramp speed',
  '8u-2-1':'sound', '8u-2-2':'pitch', '8u-2-3':'sonic', '8u-2-4':'noise',
  '8u-3-1':'thermometer', '8u-3-2':'melt phase', '8u-3-3':'boil evap phase', '8u-3-4':'sublime phase',
  '8u-4-1':'ray', '8u-4-2':'reflect', '8u-4-3':'mirror', '8u-4-4':'refract', '8u-4-5':'color',
  '8u-5-1':'lensray', '8u-5-2':'opticalDevice lens', '8u-5-3':'lens lensray', '8u-5-4':'eye', '8u-5-5':'scope',
  '8u-6-1':'mass', '8u-6-2':'density', '8u-6-3':'weigh', '8u-6-4':'volume density',
  '8d-7-1':'force', '8d-7-2':'spring', '8d-7-3':'gravity force',
  '8d-8-1':'inertia', '8d-8-2':'pair force', '8d-8-3':'friction frictionLab grip', '8d-8-4':'resultant',
  '8d-9-1':'solid pressureLab stack', '8d-9-2':'liquid pressureLab', '8d-9-3':'air', '8d-9-4':'pump air', '8d-9-5':'flow',
  '8d-10-1':'buoyLab', '8d-10-2':'arch buoyLab', '8d-10-3':'float coupled', '8d-10-4':'hydro float',
  '8d-11-1':'work', '8d-11-2':'power', '8d-11-3':'energy energyLab', '8d-11-4':'conversion energy',
  '8d-12-1':'lever arm leverLab', '8d-12-2':'scale lever', '8d-12-3':'pulley', '8d-12-4':'eff incline',
  '9-13-1':'molecule', '9-13-2':'internal', '9-13-3':'heat heatLab',
  '9-14-1':'engine', '9-14-2':'fuel', '9-14-3':'conserve source',
  '9-15-1':'charge', '9-15-2':'wire network', '9-15-3':'network wire', '9-15-4':'ammeter meter',
  '9-15-5':'current meter', '9-16-1':'voltage meter', '9-16-2':'voltageLaw meter', '9-16-3':'resist', '9-16-4':'slider dynamic',
  '9-17-1':'iu ir', '9-17-2':'ohmLaw ohm', '9-17-3':'rx lampR', '9-17-4':'ohm dynamic limit box',
  '9-18-1':'kwh', '9-18-2':'rating gear pgraph', '9-18-3':'lampP', '9-18-4':'joule jouleLab',
  '9-19-1':'home', '9-19-2':'overload home', '9-19-3':'protect home',
  '9-20-1':'magnet', '9-20-2':'coil', '9-20-3':'relay coil', '9-20-4':'motor', '9-20-5':'induce',
  '9-21-1':'phone', '9-21-2':'wave', '9-21-3':'broadcast wave', '9-21-4':'fiber wave',
  '9-22-1':'source', '9-22-2':'nuclear', '9-22-3':'solar source', '9-22-4':'resource source',
  'exam-force-motion':'pair force inertia friction resultant', 'exam-pressure-buoyancy':'coupled float arch liquid density',
  'exam-machine-efficiency':'eff lever pulley incline', 'exam-thermal':'phase internal heat fuel',
  'exam-optics':'lens mirror reflect refract eye', 'exam-sound':'pitch sound sonic noise',
  'exam-dynamic-circuit':'dynamic sensor limit', 'exam-multigear':'gear rating joule',
  'exam-electric-experiment':'fault meter slider rx', 'exam-electric-data':'lampP lampR variables',
  'exam-experiment-data':'variables graph iu heatLab', 'exam-electromagnetic':'induce motor coil'
};
export const routeIds = id => (routes[id] || '').split(' ').filter(Boolean);

// Additional short worked checks where a broad topic would miss the actual skill.
const supplemental = {
  ramp:['斜面分段测速','按车头经过的位置划分区间，标距离和时刻','同一段用终点时刻减起点时刻，路程也取两点之差','用 v=s/t 分段算，再用全程总路程除以总用时','车头经过 30 cm、90 cm 两处的时刻为 2 s、5 s，这段的平均速度是多少？','路程为 0.60 m，用时 3 s，所以平均速度为 0.20 m/s。'],
  thermometer:['温度计读数','由相邻标数和格数算一小格的温度','找零刻度和数值增大方向，判断零上或零下','普通液体温度计示数稳定后，玻璃泡仍浸在液体中，视线与液柱顶端相平','0 ℃ 到 −10 ℃ 分成 5 格，液面在零下第 3 格，读多少？','每格 2 ℃，在零下，所以读 −6 ℃。'],
  sublime:['升华与凝华辨析','圈出发生变化的物质，判断它原来的状态','确认中间没有经过液态，再比较初态和末态','固态直接变气态是升华，吸热。气态直接变固态是凝华，放热','冬天窗内侧的冰花由水蒸气直接形成，属于哪种变化？','水蒸气直接变成冰晶，属于凝华，向外放热。'],
  opticalDevice:['从用途反推物距','先判断像能否落在屏上，再看是放大还是缩小','相机取倒立缩小实像，u>2f。投影仪取倒立放大实像，f<u<2f','用放大镜直接看正立放大虚像时，物体放在焦点以内','焦距 10 cm 的凸透镜要在屏上成放大像，物距 8、15、30 cm 选哪个？','选 15 cm。能投到屏上且放大，物距应在 10 cm 与 20 cm 之间。'],
  scope:['物镜和目镜分两次看','先按光线方向认出靠物体的物镜、靠眼睛的目镜','显微镜物镜把近物成放大实像，开普勒望远镜物镜把远物成缩小实像','把第一次的像当作目镜的物，目镜像放大镜一样增大视角','开普勒望远镜物镜形成缩小像，为什么仍能看清远物？','第一次的像靠近目镜，目镜进一步增大观察的视角。'],
  mass:['质量判断与天平读数','同一物体若所含物质的多少不变，改变位置或形状不改变质量','空载游码归零调平，左物右码，称量时调砝码和游码至平衡','质量等于砝码总质量加游码左边缘对应的读数','右盘有 50 g 和 10 g 砝码，游码读数 2.4 g，左盘物体质量是多少？','50 g + 10 g + 2.4 g = 62.4 g。'],
  volume:['辨认不变量再比密度','找出题目中保持不变的是质量还是容积','同一份物质用 ρ=m/V 比较体积变化前后的密度','同瓶装满不同液体时取相同容积，扣掉空瓶质量再比较','空瓶 50 g，装满水 250 g，装满油 210 g。油的密度是水的几倍？','等体积时密度比等于质量比，(210−50)/(250−50)=0.8。'],
  pump:['活塞运动与阀门开合','画出活塞下方空间，判断体积和气压的变化','上提时下方压强降低，底阀打开，大气压使水进入筒内','下压时底阀关闭，活塞阀打开，水进入活塞上方，下次上提时排出','上提活塞时，若筒壁漏气，为什么很难抽上水？','外界空气进入，筒内外难以形成足以抬升水柱的压强差。'],
  conversion:['跟踪机械能的去向','以同一物体为对象，标出起点和终点的速度、高度与形变','比较动能和势能的增减，检查有没有摩擦或外力做功','只有动能与势能相互转化时，减少量才等于增加量','小球沿粗糙斜面下滑，重力势能减少 6 J，动能增加 4 J，机械能怎样变？','动能和势能的变化相加，4−6=−2 J，机械能减少 2 J。'],
  scale:['杆秤调零与定刻度','以提纽为支点，空秤平衡时标出秤砣零位','加物后写出相对零位的力矩变化，物重 × 载物臂 = 砣重 × 移动距离','保持提纽和秤砣不变，按正比关系标质量刻度','载物臂 5 cm，秤砣 100 g，从零位移出 15 cm，物体质量是多少？','两侧的 g 约去，物体质量为 100 g × 15/5 = 300 g。'],
  conserve:['能量收支核对','圈定系统和变化过程，标出输入的能量','把有用输出、内部增加的能量和散向环境的能量分别列出，避免重复','由能量守恒补缺项，再核对单位和转化方向','电机输入 500 J 电能，输出机械能 380 J，其余全部发热，产生多少热量？','500 J − 380 J = 120 J。'],
  ammeter:['识别电流表测量对象','沿电流路径找出与电流表串联的用电器，区分干路和支路','由接线柱确定量程，满量程除以总格数得分度值','按指针偏转的格数读数，写出单位 A','0～0.6 A 量程均分 30 格，指针在第 18 格，示数多少？','每格 0.02 A，18 格对应 0.36 A。'],
  current:['节点法求支路电流','标出分流点和汇流点，识别电表在干路还是支路','串联各处电流相等，并联干路电流等于各支路电流之和','用流入与流出电流相等检查结果，支路电流不一定相等','两支路并联，干路 0.8 A，一支路 0.3 A，另一支路呢？','由 I=I₁+I₂ 得 I₂=0.8 A−0.3 A=0.5 A。'],
  voltage:['判断电压表测谁','标出电压表两端的接点，把理想导线直接相连的点视为同一点','找与这两点并联的元件或整段电路','按量程和分度值读数，注意 V 与 mV 的换算','电压表跨在灯泡两端，0～3 V 共 30 格，偏转 12 格，灯泡电压多少？','分度值 0.1 V，灯泡两端电压是 1.2 V。'],
  voltageLaw:['串联分压与并联等压','先看各用电器两端是否分别接到同一对节点','并联各支路电压相等，串联总电压等于各段电压之和','用已知段电压求未知量，只有等阻串联才可直接均分','两个定值电阻串联接在 6 V 电源上，一个分得 2 V，另一个分得多少？','由 U=U₁+U₂ 得 U₂=6 V−2 V=4 V。'],
  ohmLaw:['同一导体、同一状态列式','圈出同一段导体在同一状态下的 U、I、R','把电压换成 V，电流换成 A，电阻换成 Ω，再用 I=U/R','求电阻用 R=U/I。比较前后状态时先确认温度等条件是否改变','定值电阻两端电压 3 V，通过的电流 150 mA，阻值是多少？','150 mA = 0.15 A，R = 3 V ÷ 0.15 A = 20 Ω。'],
  overload:['区分短路和过载','先看题图中是否有导线直接连接火线与零线','若各支路正常，求同时工作的用电器总功率','对电热器等纯电阻负载，用 I总=P总/U 与额定电流比较','两台 1 100 W 电热器并联在 220 V 电路中，同时正常工作时总电流多少？','总功率 2 200 W，总电流 2 200 W ÷ 220 V = 10 A。'],
  protect:['题图中的保护作用','只分析题图，找出可能带电的金属外壳和人体接触位置','看人体是否可能与带电部分、大地等构成通路','区分保护接地、漏电保护与过流保护各自针对的故障','题图中用电器金属外壳与保护地线相连，目的是什么？','绝缘损坏时提供故障电流通路，降低外壳带电造成的触电风险。'],
  phone:['电话中的信号转换','从话筒端找声音引起的振动','沿线路追踪传递声音信息的电信号','在听筒端找把电信号还原为声音的装置','传统有线电话的听筒完成哪一步转换？','听筒将电信号转换为振动，发出声音。'],
  broadcast:['发送、传播和接收','辨认声、像等原始信息，找出发送装置','判断信号如何加载到电磁波上，经什么介质或空间传播','在接收端按选频、还原信号、输出声音或图像的顺序说明','收音机调台时，为什么能换到另一个电台？','调谐选择了不同频率的信号，再还原出相应声音。'],
  fiber:['选择传输方式','辨认传输路径是光纤、卫星链路还是地面无线链路','光纤用光信号，卫星通信常用微波，两者都是电磁波','按题给路径和速度求传播时间，多段分别算再相加','光在光纤中速度为 2×10⁸ m/s，传输 200 km 要多久？','200 km = 2×10⁵ m，t=s/v=0.001 s，即 1 ms。'],
  nuclear:['辨认裂变、聚变与发电过程','比较反应前后原子核的种类和大小','重核分裂为较轻的核是裂变，轻核结合成较重的核是聚变','常规核电站利用可控裂变，依次追踪核能、内能、机械能和电能','太阳内部释放能量和常规核电站发电分别利用哪种核反应？','太阳内部主要是核聚变，常规核电站利用核裂变。'],
  solar:['区分光热和光伏','先找装置的直接输出是热量还是电能','热水器把太阳能转为内能，光伏电池把太阳能转为电能','给出辐照功率密度时，入射能量等于功率密度乘面积和时间，再乘效率求有用能量','一块光伏板接收太阳能 800 J，输出电能 160 J，效率是多少？','η=160 J ÷ 800 J = 20%。']
};
export function guidesFor(id, lessons) {
  return routeIds(id).map(key => {
    if (key==='measure') return {...lessons[key],title:'刻度尺与停表读数',steps:[
      '先看零刻度和分度值，确认刻度增大的方向',
      '刻度尺两端都估读到分度值的下一位，用末读数减初读数。停表先读分针，再读秒针，注意半分钟刻度',
      '统一单位，只对同一物理量的有效重复测量求平均值，减小随机误差'
    ]};
    if (lessons[key]) return lessons[key];
    const [title,a,b,c,quiz,answer] = supplemental[key];
    return {id:key,title,steps:[a,b,c],quiz,answer};
  });
}
