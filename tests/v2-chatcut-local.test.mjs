import assert from 'node:assert/strict';
import test from 'node:test';
import {DesktopChatCut} from '../server/production-chatcut.mjs';

function client(supports){
  const events=[];
  const bridge=new DesktopChatCut({}, {connect:async()=>({
    async request(method,params){
      events.push([method,params]);
      if(method==='tools/list')return {tools:[{name:'push_asset',inputSchema:{properties:supports?{skipTranscription:{type:'boolean'}}:{}}}]};
      return {structuredContent:{assetId:'opaque-test-id'}};
    },
    close:()=>events.push(['closed'])
  })});
  return {bridge,events};
}

test('ChatCut 缺少关闭云端转写的选项时，不导入录课',async()=>{
  const {bridge,events}=client(false);
  await assert.rejects(bridge.session(call=>call('push_asset',{filePath:'/local/classroom.mp4'})),{status:503});
  assert.deepEqual(events.map(([op])=>op),['tools/list','closed']);
});

test('ChatCut 导入强制跳过云端转写，不依赖当前窗口打开了项目',async()=>{
  const {bridge,events}=client(true);
  await bridge.session(call=>call('push_asset',{filePath:'/local/classroom.mp4',skipTranscription:false}));
  assert.deepEqual(events.map(([op])=>op),['tools/list','tools/call','closed']);
  assert.equal(events[1][1].arguments.skipTranscription,true);
});
