import * as fs from 'fs'
import type { StructuredPlanfile } from '../src/planfile'
import { internalRenderPlan, planIsEmpty, renderPlan } from '../src/render'
import { getExecOutput } from '@actions/exec'

jest.mock('@actions/exec')

const mockedgetExecOutput = jest.mocked(getExecOutput, { shallow: true })

afterEach(() => {
  mockedgetExecOutput?.mockReset()
})

test.each([
  'basic/0-create',
  'basic/1-modify',
  'basic/2-delete',
  'basic/5-terragrunt',
  'basic/7-create-hundreds'
])('render terraform successful', async (arg) => {
    const json = fs.readFileSync(`tests/fixtures/${arg}/plan.json`, 'utf-8')
    const plan = fs.readFileSync(`tests/fixtures/${arg}/plan.txt`, 'utf-8')
    mockedgetExecOutput.mockImplementationOnce(() =>
      Promise.resolve({ exitCode: 0, stdout: plan, stderr: '' })
    )
    mockedgetExecOutput.mockImplementationOnce(() =>
      Promise.resolve({ exitCode: 0, stdout: json, stderr: '' })
    )
    const plans = await renderPlan({
      planfile: `tests/fixtures/${arg}/plan.json`,
      terraformCommand: 'terraform',
      workingDirectory: '/'
    })
    expect(getExecOutput).toHaveBeenCalledTimes(2)
    // expects 1 plan after execution
    expect(plans).toHaveLength(1)
  }
)

test.each(['basic/6-terragrunt-multiplan'])('render terragrunt successful', async (arg) => {
  const json = fs.readFileSync(`tests/fixtures/${arg}/plan.json`, 'utf-8')
  const plan = fs.readFileSync(`tests/fixtures/${arg}/plan.txt`, 'utf-8')
  mockedgetExecOutput.mockImplementationOnce(() =>
    Promise.resolve({ exitCode: 0, stdout: plan, stderr: '' })
  )
  mockedgetExecOutput.mockImplementation(() =>
    Promise.resolve({ exitCode: 0, stdout: json, stderr: '' })
  )
  const plans = await renderPlan({
    planfile: `tests/fixtures/${arg}/plan.json`,
    terraformCommand: 'terragrunt',
    workingDirectory: '/'
  })
  expect(getExecOutput).toHaveBeenCalledTimes(3)
  // expects 1 plans after execution
  expect(plans).toHaveLength(3)
})

describe('output changes', () => {
  const planfile = (
    outputs: Record<string, 'no-op' | 'create' | 'update'>
  ): StructuredPlanfile => ({
    format_version: '1.2',
    output_changes: Object.fromEntries(
      Object.entries(outputs).map(([name, action]) => [name, { actions: [action] }])
    )
  })

  test('plan with only output changes is not empty', () => {
    const text = '\nChanges to Outputs:\n  + foo = "bar"\n\nYou can apply this plan\n'
    const plan = internalRenderPlan(planfile({ foo: 'create' }), text)
    expect(plan.outputs).toEqual({ names: ['foo'], content: '```diff\n+ foo = "bar"\n```' })
    expect(planIsEmpty(plan)).toBe(false)
  })

  test('multi-line values may contain blank lines', () => {
    const text =
      'Changes to Outputs:\n  + a = <<-EOT\n        x\n        \n\n        y\n    EOT\n  + b = 1\n'
    const plan = internalRenderPlan(planfile({ a: 'create', b: 'create' }), text)
    expect(plan.outputs?.names).toEqual(['a', 'b'])
    expect(plan.outputs?.content).toContain('+ b = 1')
  })

  test('plan with only unchanged outputs is empty', () => {
    const plan = internalRenderPlan(planfile({ foo: 'no-op' }), '\nNo changes.\n')
    expect(planIsEmpty(plan)).toBe(true)
  })

  test('outputs omitted from the human-readable plan do not cause errors', () => {
    const plan = internalRenderPlan(planfile({ foo: 'update' }), '\nNo changes.\n')
    expect(planIsEmpty(plan)).toBe(true)
  })

  test('outputs are matched to the correct plan', () => {
    const text = [
      'Changes to Outputs:',
      '  + id = "first"',
      'Terraform used the selected providers',
      'Changes to Outputs:',
      '  + id   = "second"',
      '  + name = "foo"'
    ].join('\n')
    const first = internalRenderPlan(planfile({ id: 'create' }), text)
    const second = internalRenderPlan(planfile({ id: 'create', name: 'create' }), text)
    const other = internalRenderPlan(planfile({ other: 'create' }), text)
    expect(first.outputs?.content).toContain('first')
    expect(second.outputs?.content).toContain('second')
    expect(other.outputs).toBeUndefined()
  })
})
