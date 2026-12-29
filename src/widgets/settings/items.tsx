import { LegendList } from '@legendapp/list/react-native'
import { Assets, Icons } from 'assets'
import clsx from 'clsx'
import Favicon from 'components/Favicon'
import { FileIcon } from 'components/FileIcon'
import { MySwitch } from 'components/MySwitch'
import { useIconColor } from 'lib/glass'
import { renderToKeys } from 'lib/shortcuts'
import { observer } from 'mobx-react-lite'
import {
  Image,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native'
import { useStore } from 'store'
import { ItemType } from 'lib/item'
import { useState, useEffect, useMemo } from 'react'
import { Input } from 'components/Input'

// Helper to check if a shortcut matches the search filter
function shortcutMatchesFilter(shortcut: string | undefined, filter: string): boolean {
  if (!shortcut) return false

  // Normalize both strings for comparison
  const normalizedShortcut = shortcut.toLowerCase().split('+').sort().join('+')
  const normalizedFilter = filter.toLowerCase().split('+').sort().join('+')

  // Exact match
  if (normalizedShortcut === normalizedFilter) return true

  // Check if all filter parts are contained in the shortcut
  const filterParts = filter.toLowerCase().split('+')
  const shortcutParts = shortcut.toLowerCase().split('+')

  return filterParts.every(part => shortcutParts.includes(part))
}

const RenderItem = observer(({ item }: any) => {
  const store = useStore()
  const itemShortcut = store.ui.shortcuts[item.id]
  const iconColor = useIconColor()
  const isDisabled = store.ui.isItemDisabled(item.id)

  return (
    <View
      className={clsx('flex-row items-center py-2 px-3 gap-2', {
        'opacity-50': isDisabled,
      })}>
      <View style={{ marginRight: 8 }}>
        <MySwitch
          value={!isDisabled}
          onValueChange={v => {
            if (v) {
              store.ui.enableItem(item.id)
            } else {
              store.ui.disableItem(item.id)
            }
          }}
        />
      </View>
      {!!item.url && item.type !== ItemType.BOOKMARK && (
        <FileIcon url={item.url} className={'w-6 h-6'} />
      )}
      {item.type !== ItemType.CUSTOM && !!item.icon && <Text>{item.icon}</Text>}
      {item.type === ItemType.CUSTOM && !!item.icon && (
        <View className="w-6 h-6 rounded-md items-center justify-center chip">
          {/* @ts-expect-error */}
          {Icons[item.icon] && (
            <Image
              // @ts-expect-error
              source={Icons[item.icon]}
              style={{
                tintColor: item.color,
                height: 16,
                width: 16,
              }}
            />
          )}
        </View>
      )}
      {!!item.iconImage && (
        <Image
          source={item.iconImage}
          className="w-6 h-6"
          resizeMode="contain"
        />
      )}
      {!!item.IconComponent && <item.IconComponent />}
      {item.type === ItemType.BOOKMARK && (
        <Favicon
          icon={item.favicon}
          fallback={item.faviconFallback}
          className="h-6 w-6"
        />
      )}
      <Text className="flex-1 text text-sm" numberOfLines={1}>
        {item.name}
      </Text>
      <TouchableWithoutFeedback
        onPress={() => {
          if (!isDisabled) {
            store.shortcuts.setShowKeyboardRecorderForItem(true, item.id)
          }
        }}>
        <View className="flex-row gap-1">
          <View className="flex-row gap-1 items-center">
            {!isDisabled && itemShortcut ? (
              <View className="flex-row items-center gap-1">
                {renderToKeys(itemShortcut)}
                <TouchableOpacity
                  testID="item-shortcut-clear"
                  onPress={() => {
                    store.shortcuts.setShortcut(item.id, '')
                  }}>
                  <Image
                    source={Assets.close}
                    className="h-4 w-4 ml-2"
                    style={{ tintColor: iconColor }}
                  />
                </TouchableOpacity>
              </View>
            ) : (
              <Text className="text-xs darker-text">{isDisabled ? 'Disabled' : 'Click to set'}</Text>
            )}
          </View>
        </View>
      </TouchableWithoutFeedback>
    </View>
  )
})


export const Items = observer(() => {
  const store = useStore()
  const iconColor = useIconColor()
  const [query, setQuery] = useState('')
  const shortcutSearchFilter = store.shortcuts.shortcutSearchFilter

  // Clear query on unmount
  // biome-ignore lint/correctness/useExhaustiveDependencies: only on unmount
  useEffect(() => {
    return () => {
      store.ui.setQuery('')
      store.shortcuts.clearShortcutSearch()
    }
  }, [])

  // Update store query for fuzzy search
  const handleQueryChange = (text: string) => {
    setQuery(text)
    store.ui.setQuery(text)
  }

  // Filter items based on shortcut search filter
  const filteredItems = useMemo(() => {
    let items = store.ui.items

    // If there's a shortcut filter, filter items by shortcut
    if (shortcutSearchFilter) {
      items = items.filter(item => {
        const itemShortcut = store.ui.shortcuts[item.id]
        return shortcutMatchesFilter(itemShortcut, shortcutSearchFilter)
      })
    }

    return items
  }, [store.ui.items, shortcutSearchFilter, store.ui.shortcuts])

  return (
    <View className="flex-1 h-full p-4">
      <View className="flex-1 p-2 gap-1 card">
        <View className="flex-row gap-8 p-4">
          <View className="flex-1">
            <Text className="text">Global Shortcuts</Text>
          </View>
          <TouchableOpacity
            onPress={() =>
              store.ui.confirm(
                'Restore Default Shortcuts',
                store.shortcuts.restoreDefaultShorcuts,
              )
            }>
            <Text className="darker-text text-sm">Restore Defaults</Text>
          </TouchableOpacity>
        </View>
        <View className="border-t border-color z-0 mb-3" />
        <View className="flex-row items-center gap-2 mx-2">
          <Input
            bordered
            value={query}
            onChangeText={handleQueryChange}
            placeholder="Type to search..."
            testID="items-search"
            className="flex-1"
            autoCorrect={false}
            autoCapitalize="none"
            clearButtonMode="while-editing"
          />
          <TouchableOpacity
            onPress={store.shortcuts.startShortcutSearch}
            className={clsx(
              'w-8 h-8 items-center justify-center field',
              {
                'border-[#00000070] dark:border-[#FFFFFF80]': shortcutSearchFilter,
              }
            )}
          >
            <Text className="text text-base">⌨</Text>
          </TouchableOpacity>
        </View>
        {shortcutSearchFilter && (
          <View className="flex-row items-center gap-2 mx-2 mt-2 p-2 chip rounded-lg">
            <Text className="text text-sm">Filtering by shortcut:</Text>
            <View className="flex-row items-center gap-1">
              {renderToKeys(shortcutSearchFilter)}
            </View>
            <TouchableOpacity
              onPress={store.shortcuts.clearShortcutSearch}
              className="ml-auto"
            >
              <Image
                source={Assets.close}
                className="h-4 w-4"
                style={{ tintColor: iconColor }}
              />
            </TouchableOpacity>
          </View>
        )}
        <LegendList
          className="flex-1"
          contentContainerStyle={{ paddingHorizontal: 8, paddingVertical: 8 }}
          data={filteredItems}
          extraData={filteredItems} // Fork: else a moved row keeps its old index (see search.widget)
          keyExtractor={item => item.id}
          renderItem={RenderItem}
          recycleItems
        />
      </View>
    </View>
  )
})
