import { useEffect, useId, useState, type FormEvent } from 'react'
import type { Profile, Sex } from '@/domain/types'
import type { ProfileField } from '@/domain/profile'
import { ProfileValidationError } from '@/domain/profile'
import { appStore } from '@/app/AppStore'
import { Button, Field, SelectField } from './ui'
import styles from './ProfileForm.module.css'

export function ProfileForm({
  profile,
  onSaved,
  compact = false
}: {
  profile: Profile | null
  onSaved?: () => void
  compact?: boolean
}) {
  const formId = useId()
  const [sex, setSex] = useState<Sex>(profile?.sex ?? 'female')
  const [age, setAge] = useState(profile ? String(profile.age) : '')
  const [heightCm, setHeightCm] = useState(profile ? String(profile.heightCm) : '')
  const [weightKg, setWeightKg] = useState(profile ? String(profile.weightKg) : '')
  const [errors, setErrors] = useState<Partial<Record<ProfileField, string>>>({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!profile) return
    setSex(profile.sex)
    setAge(String(profile.age))
    setHeightCm(String(profile.heightCm))
    setWeightKg(String(profile.weightKg))
  }, [profile])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    setErrors({})
    setSaving(true)
    try {
      await appStore.saveProfileFromInput({
        sex,
        age: Number(age),
        heightCm: Number(heightCm),
        weightKg: Number(weightKg)
      })
      onSaved?.()
    } catch (error) {
      if (error instanceof ProfileValidationError) {
        setErrors(error.fields)
      } else {
        appStore.notify('error', error instanceof Error ? error.message : '身体档案保存失败')
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <div className={styles.grid}>
        <SelectField
          id={`${formId}-sex`}
          label="生理性别"
          value={sex}
          onChange={(value) => setSex(value as Sex)}
          hint="只用于 Mifflin-St Jeor 基础代谢估算"
          error={errors.sex}
        >
          <option value="female">女性</option>
          <option value="male">男性</option>
        </SelectField>
        <Field
          label="年龄"
          type="number"
          inputMode="numeric"
          min={13}
          max={99}
          suffix="岁"
          value={age}
          onChange={(event) => setAge(event.target.value)}
          error={errors.age}
        />
        <Field
          label="身高"
          type="number"
          inputMode="decimal"
          min={120}
          max={230}
          suffix="cm"
          value={heightCm}
          onChange={(event) => setHeightCm(event.target.value)}
          error={errors.heightCm}
        />
        <Field
          label="体重"
          type="number"
          inputMode="decimal"
          min={30}
          max={250}
          suffix="kg"
          value={weightKg}
          onChange={(event) => setWeightKg(event.target.value)}
          error={errors.weightKg}
        />
      </div>

      <div className={styles.footer}>
        <p>
          只在本机计算，不会上传。水目标按 35 ml/kg 估算，糖和脂肪参考线只用于可视化，不是医学建议。
        </p>
        <Button type="submit" loading={saving}>
          {profile ? '更新档案' : '建立身体档案'}
        </Button>
      </div>

      {profile && !compact ? (
        <dl className={styles.metrics} aria-label="根据身体档案计算的目标">
          <div>
            <dt>基础代谢</dt>
            <dd>{profile.bmrKcal}</dd>
            <span>kcal / 天</span>
          </div>
          <div>
            <dt>参考消耗</dt>
            <dd>{profile.dailyEnergyKcal}</dd>
            <span>kcal / 天 · 系数 1.4</span>
          </div>
          <div>
            <dt>饮水目标</dt>
            <dd>{profile.waterGoalMl}</dd>
            <span>ml / 天</span>
          </div>
          <div>
            <dt>糖参考线</dt>
            <dd>{profile.sugarRefG}</dd>
            <span>g / 天</span>
          </div>
          <div>
            <dt>脂肪参考线</dt>
            <dd>{profile.fatRefG}</dd>
            <span>g / 天</span>
          </div>
        </dl>
      ) : null}
    </form>
  )
}