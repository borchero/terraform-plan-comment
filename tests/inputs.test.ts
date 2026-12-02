import * as fs from 'fs'
import { renderInputPlan, type PlanInputs } from '../src/inputs'
import { getExecOutput } from '@actions/exec'

jest.mock('@actions/exec')

const mockedGetExecOutput = jest.mocked(getExecOutput, { shallow: true })

afterEach(() => {
  mockedGetExecOutput.mockReset()
})

function inputs(overrides: Partial<PlanInputs>): PlanInputs {
  return {
    planfile: '',
    planJson: '',
    planText: '',
    terraformCmd: 'terraform',
    workingDirectory: 'tests/fixtures',
    ...overrides
  }
}

test.each(['basic/0-create', 'basic/1-modify', 'basic/2-delete', 'basic/6-terragrunt-multiplan'])(
  'files render the same plan as the planfile',
  async (arg) => {
    const json = fs.readFileSync(`tests/fixtures/${arg}/plan.json`, 'utf-8')
    const text = fs.readFileSync(`tests/fixtures/${arg}/plan.txt`, 'utf-8')
    mockedGetExecOutput.mockResolvedValueOnce({ exitCode: 0, stdout: text, stderr: '' })
    mockedGetExecOutput.mockResolvedValueOnce({ exitCode: 0, stdout: json, stderr: '' })
    const fromPlanfile = await renderInputPlan(inputs({ planfile: '.planfile' }))

    const fromFiles = await renderInputPlan(
      inputs({ planJson: `${arg}/plan.json`, planText: `${arg}/plan.txt` })
    )

    expect(fromFiles).toEqual(fromPlanfile)
    // Rendering from files never calls Terraform.
    expect(getExecOutput).toHaveBeenCalledTimes(2)
  }
)

test.each([
  [{}, 'Set either `planfile` or `plan-json` and `plan-text`.'],
  [{ planJson: 'a.json' }, '`plan-json` and `plan-text` must be set together.'],
  [{ planText: 'a.txt' }, '`plan-json` and `plan-text` must be set together.'],
  [
    { planfile: '.planfile', planJson: 'a.json', planText: 'a.txt' },
    'Set either `planfile` or `plan-json` and `plan-text`, not both.'
  ]
])('invalid inputs %p are refused', async (overrides, message) => {
  await expect(renderInputPlan(inputs(overrides))).rejects.toThrow(message)
  expect(getExecOutput).not.toHaveBeenCalled()
})
