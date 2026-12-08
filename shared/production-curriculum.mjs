// Ordered titles from the two teacher-approved 2026 autumn plans. The
// curriculum only fills a title; it provides no evidence of what was taught.
const autumn2026={
  八年级:['机械运动①','机械运动②','声现象①','声现象②','物态变化①','物态变化②','光的直线传播与反射','期中考试复习',
    '平面镜成像','光的折射与色散','透镜成像规律','透镜成像应用','质量与密度','密度的测量','密度的应用','期末考试复习'],
  九年级:['内能和比热容','内能的利用','电流和电路（上、下）','电流与电压规律','电阻','欧姆定律的实验及图像','欧姆定律的应用',
    '欧姆定律取值范围专题','电能、电功、电功率','电功率实验、焦耳定律','电功率的比值与挡位','电功率的动态电路与取值范围',
    '电功率的综合计算及压轴题','生活用电','磁现象','电与磁、信息与能源'],
};
export function scheduledTopic({grade,year,term,lessonNo}){
  if(String(year)!=='2026'||term!=='秋季')return '';
  return autumn2026[grade]?.[Number(lessonNo)-1] || '';
}
