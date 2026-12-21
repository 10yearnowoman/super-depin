// Report wording derived from the approved A mockup and the existing source-methods.md.
// O*NET Interest Profiler Manual (S01), IPIP keyed items (S06),
// Schein working paper (S07), Career Anchors 4th ed. excerpt (S08).
// The instrument is DEPIN's local adaptation, not the official original forms.
export const REPORT_GROUPS = [
  {
    "section": "RIASEC",
    "id": "interests",
    "title": "职业兴趣",
    "model": "霍兰德 RIASEC · 参照 O*NET 兴趣测评手册",
    "count": "30 道题 · 6 个维度 · 每维 5 题",
    "intro": "职业兴趣指对不同工作活动的喜好程度。霍兰德框架依据活动内容将兴趣分为六类，本报告使用得聘改写的活动题呈现个人的六维兴趣轮廓。",
    "summaryTitle": "职业兴趣轮廓",
    "accent": "#608570",
    "tint": "#f0f4ef",
    "dimensions": [
      {
        "code": "R",
        "name": "现实型",
        "meaning": "这一维度关注使用工具、仪器和设备，从事制作、安装、调试及解决实际工程问题的活动。",
        "focus": "动手操作、设备使用和实物制作"
      },
      {
        "code": "I",
        "name": "研究型",
        "meaning": "这一维度关注分析资料、探究现象背后的原因、检验想法，以及运用推理解决问题。",
        "focus": "研究分析、探究原因和推理解决问题"
      },
      {
        "code": "A",
        "name": "艺术型",
        "meaning": "这一维度关注创意构思、自我表达及通过文字、视觉、声音等形式呈现想法，通常涉及丰富的想象和开放性的表达方式。",
        "focus": "创作表达、新颖设计和不同呈现方式"
      },
      {
        "code": "S",
        "name": "社会型",
        "meaning": "这一维度关注教学指导、倾听支持、协作以及为他人提供帮助与服务，活动的核心是理解和回应他人的需要。",
        "focus": "指导、帮助与服务他人"
      },
      {
        "code": "E",
        "name": "企业型",
        "meaning": "这一维度关注组织资源、带领项目、说服沟通、商务活动和对决策产生影响，常见于需要推动目标实现的活动。",
        "focus": "组织协调、说服沟通及推动目标实现"
      },
      {
        "code": "C",
        "name": "常规型",
        "meaning": "这一维度关注按明确规范整理信息、核对记录、维护数据及完成有序、可重复的工作流程。",
        "focus": "信息整理、细节核对和规范流程"
      }
    ]
  },
  {
    "section": "BIG5",
    "id": "personality",
    "title": "人格特质",
    "model": "大五人格 · 参照 IPIP-50 公开题项",
    "count": "50 道题 · 5 个维度 · 每维 10 题",
    "intro": "大五人格从五个连续维度描述个体的行为方式、社会互动、情绪体验及思维倾向。结合本次答卷，报告呈现各项人格特质的自我报告程度。",
    "summaryTitle": "人格特质轮廓",
    "accent": "#9a745b",
    "tint": "#f6efea",
    "dimensions": [
      {
        "code": "E",
        "name": "外向性",
        "meaning": "外向性反映主动发起交流、参与社交、在人际场合表达自己以及接受关注的自我报告倾向。",
        "focus": "主动交流、社交活跃和表达自己"
      },
      {
        "code": "A",
        "name": "宜人性",
        "meaning": "宜人性反映对他人处境和感受的关注，以及体谅、帮助、合作和维护良好人际关系的倾向。",
        "focus": "关心他人、理解感受与合作体谅"
      },
      {
        "code": "C",
        "name": "尽责性",
        "meaning": "尽责性反映自我组织、提前准备、关注细节、履行责任、按计划执行以及重视完成质量的倾向。",
        "focus": "有条理地安排事务、履行责任和关注质量"
      },
      {
        "code": "N",
        "name": "情绪敏感性",
        "meaning": "情绪敏感性反映对压力、担忧、烦躁、外界干扰及情绪变化的主观体验倾向。",
        "focus": "担忧、压力体验和情绪变化"
      },
      {
        "code": "O",
        "name": "开放性",
        "meaning": "开放性反映对新观点、抽象概念、想象力与深入思考的开放程度，以及个人对创造性思维的自我评价。",
        "focus": "探索新观念、发挥想象力和开放思考"
      }
    ]
  },
  {
    "section": "VALUES",
    "id": "values",
    "title": "工作价值取向",
    "model": "借鉴 Schein 职业锚概念 · 得聘工作价值探索题",
    "count": "24 道题 · 8 个维度 · 每维 3 题",
    "intro": "工作价值取向描述个体从职业中希望获得的回报，以及对工作条件、职业发展和生活安排的重视程度。八个维度分别呈现本次作答中的价值偏好。",
    "summaryTitle": "工作价值取向轮廓",
    "accent": "#80728d",
    "tint": "#f3eff5",
    "dimensions": [
      {
        "code": "TF",
        "name": "专业技术",
        "meaning": "专业技术取向关注发展专门知识与技能，在专业领域持续精进，并从处理专业难题中获得价值感。",
        "focus": "专业技能深化与专业成就"
      },
      {
        "code": "GM",
        "name": "综合管理",
        "meaning": "综合管理取向关注统筹复杂任务、协调团队资源及承担集体成果责任，强调组织管理带来的职业回报。",
        "focus": "承担管理责任与统筹团队资源"
      },
      {
        "code": "AU",
        "name": "自主独立",
        "meaning": "自主独立取向关注个体在工作方式、时间安排和任务节奏方面拥有选择与决定的空间。",
        "focus": "自主选择工作方式、节奏和安排"
      },
      {
        "code": "SE",
        "name": "安全稳定",
        "meaning": "安全稳定取向关注工作收入与职业发展能够保持相对稳定，以及职业安排具有保障和可预期性。",
        "focus": "收入稳定、职业保障和发展可预期"
      },
      {
        "code": "EC",
        "name": "创业创造",
        "meaning": "创业创造取向关注通过自己的构想发展新产品、新业务或事业，以及在不确定条件下进行开创性实践。",
        "focus": "开创新产品、新业务或自己的事业"
      },
      {
        "code": "SV",
        "name": "社会服务",
        "meaning": "社会服务取向关注工作能否帮助他人、满足社会需要，并体现个人所认可的社会意义与价值。",
        "focus": "帮助他人、贡献个人能力和工作社会意义"
      },
      {
        "code": "CH",
        "name": "追求挑战",
        "meaning": "追求挑战取向关注克服困难、参与竞争、突破现有水平，以及从完成难度较高的目标中获得满足。",
        "focus": "克服难题、参与竞争与突破目标"
      },
      {
        "code": "LS",
        "name": "生活平衡",
        "meaning": "生活平衡取向关注职业安排与健康、个人生活及重要关系之间的协调性，重视工作在整体生活中的位置。",
        "focus": "工作与健康、个人生活及重要关系的协调"
      }
    ]
  }
]

// These descriptions describe distance/direction from the response scale midpoint.
// They are prose rules, not norm-based categories, diagnoses, or validated cutoffs.
export function interpretDimension(section, dimension, score) {
  const { focus, code } = dimension
  const position = score === 50 ? '位于量尺中点' :
    score > 85 ? '接近量尺高端' : score < 15 ? '接近量尺低端' :
    score >= 65 ? '位于量尺偏高一侧' : score <= 35 ? '位于量尺偏低一侧' :
    Math.abs(score-50)<=7.5 ? '接近量尺中点' : score > 50 ? '高于量尺中点' : '低于量尺中点'
  const middle = Math.abs(score-50)<=7.5
  const higher = score > 50
  const strength = score >= 65 ? '较多' : '一定程度'
  const emphasis = score >= 85 ? '高度' : score >= 65 ? '较为' : '一定程度地'
  let reading
  if (section === 'RIASEC') {
    reading = middle ? `对${focus}类活动的总体兴趣处于中间位置。` :
      higher ? `反映其对${focus}类活动具有${strength==='较多'?'较多':'一定程度'}的兴趣。` :
        `反映其对${focus}类活动的整体兴趣相对较弱。`
  } else if (section === 'BIG5') {
    reading = middle ? `对${focus}等特质描述的总体认同处于中间位置。` :
      higher ? `反映其对${focus}等特质描述有${strength}的认同。` :
        `反映其对${focus}等特质描述的总体认同相对较少。`
    if (code === 'N') reading += '该维度采用情绪敏感性计分方向。'
  } else {
    reading = middle ? `对${focus}的总体重视程度处于中间位置。` :
      higher ? `反映其${emphasis}重视${focus}。` :
        `反映其对${focus}的总体重视程度相对较低。`
  }
  return `${score} 分，${position}，${reading}`
}
