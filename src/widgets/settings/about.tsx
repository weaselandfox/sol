import {Assets} from 'assets'
import {observer} from 'mobx-react-lite'
import {Image, Linking, Text, TouchableOpacity, View} from 'react-native'
import {useStore} from 'store'
import packageInfo from '../../../package.json'

export const About = observer(() => {
  const store = useStore()

  return (
    <View className="flex-1 justify-center items-center gap-2">
      <Image
        source={Assets.logoMinimal}
        style={{
          height: 200,
          width: 200,
        }}
      />
      <View className="gap-2 items-center">
        <Text className="text text-3xl font-semibold">Sol</Text>
        <Text className="darker-text text-xxs">{packageInfo.version}</Text>
        <View className="flex-row items-center gap-2">
          <Text className="text">by</Text>
          <Image source={Assets.OSP} className="h-6 w-6 rounded-full" />
          <Text className="text">ospfranco</Text>
        </View>
        <View className="flex-row gap-2 mt-8">
          <TouchableOpacity
            className="field h-8 justify-center items-center w-40"
            onPress={() => {
              Linking.openURL('https://x.com/ospfranco')
            }}>
            <Text className="text text-sm">Follow Me</Text>
          </TouchableOpacity>
          <TouchableOpacity
            className="field h-8 justify-center items-center w-40"
            onPress={() => {
              Linking.openURL('https://sol.ospfranco.com/')
            }}>
            <Text className="text text-sm">Website</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  )
})
