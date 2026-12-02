import { renderPlan, renderPlanFiles, type RenderedPlan } from './render'

export type PlanInputs = {
  planfile: string
  planJson: string
  planText: string
  terraformCmd: string
  workingDirectory: string
}

export async function renderInputPlan(inputs: PlanInputs): Promise<RenderedPlan[]> {
  const rendered = inputs.planJson !== '' || inputs.planText !== ''
  if (rendered && inputs.planfile !== '') {
    throw new Error('Set either `planfile` or `plan-json` and `plan-text`, not both.')
  }
  if (rendered) {
    if (inputs.planJson === '' || inputs.planText === '') {
      throw new Error('`plan-json` and `plan-text` must be set together.')
    }
    return renderPlanFiles({
      planJson: inputs.planJson,
      planText: inputs.planText,
      workingDirectory: inputs.workingDirectory
    })
  }
  if (inputs.planfile === '') {
    throw new Error('Set either `planfile` or `plan-json` and `plan-text`.')
  }
  return renderPlan({
    planfile: inputs.planfile,
    terraformCommand: inputs.terraformCmd,
    workingDirectory: inputs.workingDirectory
  })
}
