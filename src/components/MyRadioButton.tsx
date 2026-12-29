import clsx from 'clsx'
import React, {FC} from 'react'
import {Text, TouchableOpacity, View} from 'react-native'

interface Props {
  label: string
  value: any
  onValueChange: (v: boolean) => void
  disabled?: boolean
  selected: boolean
  index?: number
}

export const MyRadioButton: FC<Props> = ({
  label,
  value,
  onValueChange,
  selected,
}) => {
  return (
    <TouchableOpacity
      className="flex-row items-center pb-2"
      onPress={() => onValueChange(value)}>
      <View
        className={clsx(
          'w-4 h-4 mr-2 rounded-full p-0.5 items-center justify-center',
          {
            'primary': selected,
            'chip': !selected,
          },
        )}>
        {selected && <View className="rounded-full bg-white dark:bg-[#141519] w-[6px] h-[6px]" />}
      </View>
      <Text
        className={clsx({
          'opacity-90': !selected,
        })}>
        {label}
      </Text>
    </TouchableOpacity>
  )
}
