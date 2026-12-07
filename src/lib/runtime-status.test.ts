import {expect,it} from 'vitest'
import {runtimeLabel,resultLabel} from './runtime-status'
it('does not confuse configured credentials with a successful real call',()=>{expect(runtimeLabel({ok:true,deepseek_configured:true,model_connection_status:'unverified'})).toContain('尚未验证');expect(runtimeLabel({ok:true,deepseek_configured:false})).toContain('未配置')})
it('labels rules, model explanation and career Demo separately',()=>{expect(resultLabel({demo_mode:false,execution_mode:'rules'})).toContain('未调用模型');expect(resultLabel({demo_mode:false,execution_mode:'rules_with_model_explanation'})).toContain('推荐发送不是模型生成');expect(resultLabel({demo_mode:true})).toContain('Demo');expect(resultLabel({demo_mode:false})).toContain('未确认')})
