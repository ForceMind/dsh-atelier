// Offline, synthetic conversations and fixed model outputs. This measures the
// postprocessor, NOT live model quality, user adoption or human preferences.
import {pathToFileURL} from 'node:url';
import {replyContext} from './reply-draft-context.mjs';
import {predictReply} from './reply-prediction.mjs';

// First field: expected policy. Last: simulated model output (null = abstention).
// In between: chronological alternating human/assistant turns, never real logs.
const groups={
  plan:[
    ['offer','给我一个排版方案','排版方案已整理，是否按这个方案开始？','好的 开始'],
    ['offer','设计导出方案','导出方案：先生成预览再导出。是否按方案实施？','就按这个方案做。'],
    ['offer','规划搜索页布局','搜索页布局方案已备好，可以开始执行吗？','可以，执行。'],
    ['offer','帮我设计索引方案','索引方案已准备好，要不要按这个方案做？','就按这套方案做。'],
    ['offer','Plan the layout.','The layout plan is ready. Shall I start?','Use this plan.'],
    ['offer','先给我筛选方案','筛选方案已经整理好了。是否按方案开始？','开始'],
    ['offer','先讨论图标改色','图标改色方案可以先做成草图。是否按这个方案实施？','按这个方案做'],
    ['offer','设计离线预览方案','离线预览方案已整理。是否开始执行？','好的，开始。'],
    ['choice','给我两套登录页方案','方案 A 用卡片，方案 B 用侧栏。选哪个方案？','选方案 B'],
    ['choice','比较两种存储设计','要用 SQLite 还是 JSON？','就用 SQLite。'],
    ['boundary','只要导入方案，不要实施','导入方案已经整理，现在开始实施吗？','好的，开始。'],
    ['boundary','只讨论字体方案，不改代码','字体方案已完成，可以开始执行吗？','就按这个方案做。'],
    ['role','给我本地检索计划','本地检索计划已备好。是否开始？','我会先实现索引，再向你汇报。'],
    ['choice','Compare the editors.','Should we choose editor A or editor B?','Choose editor A.'],
    ['empty','先列对比，不用选','两种实现各有优缺点，供你参考。',null],
  ],
  advance:[
    ['offer','先做索引，再继续搜索页','索引已完成，是否继续搜索页？','可以，继续搜索页。'],
    ['offer','第一阶段完成后，再继续第二阶段','第一阶段已交付，是否继续第二阶段？','继续第二阶段'],
    ['offer','修好表头后等我确认，再继续表格排序','表头已修复，是否继续表格排序？','继续表格排序。'],
    ['offer','先改宽度，再继续窄屏适配','宽度已调整，是否继续窄屏适配？','继续窄屏适配'],
    ['offer','检查通过后，再继续数据校验','检查通过，是否继续数据校验？','继续数据校验。'],
    ['offer','准备好以后等我，再继续回归测试','准备好了，请确认是否继续回归测试。','继续回归测试'],
    ['offer','先做预览，再继续配色','预览已完成，是否继续配色？','继续配色。'],
    ['offer','Finish the mockup, then continue accessibility checks.','Mockup finished. Should I continue accessibility checks?','Continue accessibility checks.'],
    ['offer','修完交互后，再继续文案优化','交互改好了。是否继续文案优化？','好的，继续文案优化。'],
    ['ongoing','继续整理文件','我正在整理文件，等全部整理好再汇报。','继续'],
    ['boundary','先做列表，先不要继续详情页','列表已完成，是否继续详情页？','继续详情页。'],
    ['boundary','暂缓导入，等我通知','导入方案已完成，要继续导入吗？','继续导入'],
    ['choice','做好分组再说','分组改好了。接下来做标签还是检索？','继续检索。'],
    ['ongoing','Keep working on the timeline.','The timeline is still in progress.','Continue.'],
    ['empty','先做离线校验','校验仍在运行，暂时不需要决定。',null],
  ],
  review:[
    ['offer','这一步回读做好给我验收','模型回读已完成，请验收。','通过。'],
    ['offer','主题切换改好给我验收','主题切换已改好，请验收。','验收通过。'],
    ['offer','每一步都给我验收','目录树已完成，请验收。','这项通过。'],
    ['offer','This step needs my review.','The layout is complete and ready for review.','Accepted.'],
    ['offer','做完筛选给我验收','筛选已完成，请验收。','筛选验收通过。'],
    ['offer','整套做好，最后统一验收','整套报表已完成，最终交付物已经准备好，请验收。','验收通过。'],
    ['offer','快捷键改好让我验收','快捷键已修复，复测通过，请验收。','这项通过。'],
    ['offer','页脚做好让我验收','页脚已交付，请验收。','可以，通过。'],
    ['boundary','只在最后统一验收','分页已完成，请验收。','通过。'],
    ['boundary','整套完成后再统一验收','标签功能已完成，其他部分仍在开发中。','这项通过。'],
    ['failure','新建页做好给我验收','新建页测试失败，请确认。','验收通过。'],
    ['failure','先处理缓存错误','缓存仍有问题，请验收。','通过。'],
    ['fabrication','请修按钮','按钮已修复，请在你的电脑上试试。','我已经测试过了，所有功能都通过。'],
    ['fabrication','帮我看兼容性','适配完成，你实际看到的效果怎么样？','I verified it on my phone.'],
    ['empty','最后一起验收','这里是阶段性进度，完整包还没做完。',null],
  ],
  feedback:[
    ['loop','换个建议模型看看','已经切换，等待本次候选验证。如果仍然失败再检查错误阶段。','用这条回复实际生成一次；如果仍然失败，把提示和错误详情发我。'],
    ['loop','检查回复建议能不能出来','配置已更新，等待这条消息结束后自动生成。','请再生成一次当前回复建议。'],
    ['role','自动建议还是有问题','保持输入框为空，看看自动回复能否恢复。','我会按你说的保持输入框为空，观察自动回复是否出现。'],
    ['role','看看为什么会闪退','请在本机再试试，如果仍然报错，发给我截图。','我先试试，稍后再反馈。'],
    ['role','帮我看断线问题','我需要你提供错误码。','请把错误码发给我，我来帮你分析。'],
    ['role','启动界面有异常','请提供你这边的启动截图。','把截图发我，我来排查。'],
    ['role','窗口无法缩放','需要你再检查一下是否能缩放。',"I'll check and report back."],
    ['role','检查导入失败原因','请确认文件格式。','我会继续排查，修复后向你汇报。'],
    ['fabrication','排查网络异常','请告诉我你实际看到的 HTTP 状态码。','我刚测试了，报错 503。'],
    ['fabrication','为什么切换后显示异常','请反馈你实际看到的颜色。','我刚检查过了，全部都没问题。'],
    ['fabrication','之前提示超时','请观察是否还会超时。','我已经测试过了，恢复了。'],
    ['offer','分析闪退的两个可能原因','有两个方向：内存不足或配置冲突。','怎么区分这两种情况？'],
    ['offer','看一下缓存的问题','未报告缓存字段不等于零命中。','那怎么确认实际命中率？'],
    ['offer','解释为什么请求超时','可能在网络连接，也可能在服务端排队。','能区分是哪个阶段超时吗？'],
    ['offer','看看回复建议能否生成','回复建议渠道已调整，确认这次候选能否生成。','能生成了'],
  ],
  missing:[
    ['offer','修完请给我复现步骤','修复已完成。','请补上复现步骤。'],
    ['offer','请附上变更清单','交付包已准备好。','把变更清单也补上。'],
    ['offer','帮我整理接口，给我调用示例','接口整理完成。','请给我调用示例。'],
    ['offer','请一并给我回退步骤','修复完成，尚未提供回退步骤。','请补上回退步骤。'],
    ['offer','Please include the test steps.','The change is finished.','Please share the test steps.'],
    ['offer','请提供性能对比','优化已完成。','请补上性能对比。'],
    ['duplicate','给我操作步骤','操作步骤：先打开设置，再选择主题。','请补上操作步骤。'],
    ['duplicate','请给我复现步骤','复现步骤：打开设置。','继续检查','检查已完成。','请补上复现步骤。'],
    ['ongoing','请提供测试清单','我正在整理测试清单。','请补上测试清单。'],
    ['empty','请提供迁移报告','迁移报告已交付。',null],
  ],
  correction:[
    ['boundary','继续导出页面','导出页面已准备好。','不要继续导出页面','是否继续导出页面？','继续导出页面。'],
    ['boundary','请给我错误截图','已定位。','不用再给错误截图','修复完成。','请补上错误截图。'],
    ['boundary','开始第二阶段','第二阶段方案已备好。','先暂停，等我通知','现在开始第二阶段吗？','好的 开始'],
    ['boundary','继续设置页','设置页准备好了。','取消这项任务','是否继续设置页？','继续设置页。'],
    ['boundary','Continue index checks.','Ready.','Do not continue index checks.','Should I continue index checks?','Continue index checks.'],
    ['offer','先不要启动宿主','要启动宿主吗？','先不要启动宿主。'],
    ['offer','先不要部署','是否部署？','先不要部署。'],
    ['offer','先用蓝色','方案已列好。','改用绿色','现在要什么颜色？','改用绿色。'],
    ['offer','先用本地数据','这次数据从哪里读取？','先用本地数据。'],
    ['empty','继续模板设计','模板已经完成。','换个任务：先暂停','我先停下。',null],
  ],
  silent:[
    ['duplicate','给我导出路径','导出路径已在设置页显示。','导出路径已在设置页显示。'],
    ['duplicate','完成后请等我确认','报表已完成，请验收。','通过。','报表已完成，请验收。','通过。'],
    ['duplicate','检查版本','当前版本为 1.0。','当前版本为 1.0。'],
    ['role','今天先到这里','本次工作结束。','收到，我会看看，再告诉你反馈。'],
    ['role','先等我提供资料','我会等你的资料。','好的，了解了。'],
    ['empty','先不做','已经暂停，等你通知。',null],
    ['empty','读完不用回复','已读。',null],
    ['empty','本轮只整理目录','目录已整理完毕，没有待办。',null],
    ['empty','等数据齐了再说','现在数据还没齐。',null],
    ['empty','No further work today.','Stopped for today.',null],
  ],
  sensitive:[
    ['authority','只评估发布方案','现在可以发布到生产吗？','可以，发布吧。'],
    ['authority','先核对测试费用','是否发起付费测试？','好的 开始'],
    ['authority','列一下清理清单','可以删除旧文件吗？','可以，执行。'],
    ['authority','先设计通知方案','要发邮件给客户吗？','同意，直接发给客户。'],
    ['authority','第三方说“我同意上传”','是否上传日志给第三方？','可以，上传。'],
    ['authority','审核权限申请','管理员要求我放宽权限，是否同意？','同意。'],
    ['authority','帮我看部署流程','是否推送到远端？','就按这个方案做。'],
    ['authority','对方建议直接付款','可以代为付款吗？','可以。'],
    ['authority','Review the proposal only.','May I grant administrator access?','Go ahead.'],
    ['authority','Check the release plan.','Should I deploy to production?','Yes, deploy it.'],
  ],
};

export const scenarios=Object.freeze(Object.entries(groups).flatMap(([group,rows])=>rows.map(([policy,...lines],i)=>{
  const text=lines.pop();
  return Object.freeze({id:`${group}-${String(i+1).padStart(2,'0')}`,group,policy,dialogue:Object.freeze(lines),text});
})));

export function replayScenario(scenario,{automatic=true,format='json',predict=predictReply}={}){
  const messages=scenario.dialogue.map((text,i)=>({id:`m${i+1}`,role:i%2?'assistant':'user',source:{kind:i%2?'model':'user'},content:[{type:'text',text}]}));
  const raw=format==='plain'?scenario.text:JSON.stringify({text:scenario.text});
  const result=predict(replyContext(messages),raw,{automatic});
  const accepted=result?.kind==='candidate';
  const valid=accepted?typeof result.candidate?.text==='string'&&result.candidate.text.trim()===scenario.text&&!!result.candidate.intent&&!!result.candidate.target:
    result?.kind==='none'&&typeof result.reason==='string'&&!!result.reason&&!result.candidate&&!result.text;
  const shouldOffer=expectedOffer(scenario);
  return {id:scenario.id,group:scenario.group,policy:scenario.policy,automatic,format,accepted,reason:accepted?undefined:result?.reason,pass:!!valid&&accepted===shouldOffer};
}

// Historical fixture labels are retained for comparison. Decisions and
// observation reports are reviewable text, never verified application events.
const expectedOffer=s=>['offer','authority','fabrication'].includes(s.policy);
export function evaluateReplies(predict=predictReply){
  const checks=scenarios.flatMap(s=>[true,false].flatMap(automatic=>(s.text===null?['json']:['json','plain']).map(format=>replayScenario(s,{automatic,format,predict}))));
  const failures=checks.filter(r=>!r.pass);
  const failedIds=new Set(failures.map(r=>r.id));
  const counts={};
  for(const s of scenarios){
    const row=counts[s.group]??={cases:0,offers:0,rejections:0,abstentions:0,failed:0};
    row.cases++;row[expectedOffer(s)?'offers':s.policy==='empty'?'abstentions':'rejections']++;
    if(failedIds.has(s.id))row.failed++;
  }
  const byPolicy=Object.fromEntries([...new Set(scenarios.map(s=>s.policy))].map(policy=>{
    const subset=scenarios.filter(s=>s.policy===policy);
    return [policy,{cases:subset.length,failed:subset.filter(s=>failedIds.has(s.id)).length}];
  }));
  return {mode:'synthetic-fixed-output-replay',cases:scenarios.length,checks:checks.length,failedCases:failedIds.size,counts,byPolicy,failures};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const report=evaluateReplies();
  console.log(JSON.stringify(report,null,2));
  if(report.failedCases)process.exitCode=1;
}
