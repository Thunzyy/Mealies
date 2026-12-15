import { Image, StyleSheet, View } from 'react-native';
import { useEffect, useState } from 'react';
import { useCatalogueImage } from '../context/CatalogueContext';
import { useAuth } from '../context/AuthContext';
import { foodPhotoOwner, useLocalToolPhoto } from '../lib/catalogue/localToolPhoto';
import { cachedCatalogueImage } from '../lib/catalogue/imageCache';
import { catalogueIngredientName } from '../lib/catalogue/ingredientName';
import { findPhoto, type PhotoKind } from '../../shared/catalogue-contract/photoCatalogue';
import { useTheme, useThemedStyles } from '../theme';
import AppIcon from './AppIcon';

import { photos } from '../lib/catalogue/bundledPhotos';

/** `size` is the square slot; the photo keeps its contain margin inside it. */
/** `toolId` / `foodId` are Mealie IDs: a personal photo saved for that item takes precedence. */
export default function CataloguePhoto({ kind, name, size = 64, toolId, foodId }: { kind: PhotoKind; name?: string; size?: number; toolId?: string; foodId?: string }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const lookupName = kind === 'food' && name ? catalogueIngredientName(name) : name;
  const id = findPhoto(kind, lookupName);
  const { serverUrl, user } = useAuth();
  const owner = kind === 'tool' ? toolId : foodId ? foodPhotoOwner(foodId) : undefined;
  const personal = useLocalToolPhoto(serverUrl, user?.id, owner);
  const [failedPersonal, setFailedPersonal] = useState<string>();
  const personalUri = personal && personal !== failedPersonal ? personal : undefined;
  const remote = useCatalogueImage(kind, personalUri ? undefined : lookupName);
  const [failed, setFailed] = useState<string>();
  const [cached, setCached] = useState<{ remote: string; uri: string }>();
  useEffect(() => {
    let active = true;
    if (remote) void cachedCatalogueImage(remote).then(uri => { if (active) setCached({ remote, uri }); }, () => { if (active) setFailed(remote); });
    return () => { active = false; };
  }, [remote]);
  const source = personalUri ? { uri: personalUri } : remote && failed !== remote && cached?.remote === remote ? { uri: cached.uri } : id ? photos[id] : null;
  return <View style={[styles.visual, { width: size, height: size }]} accessible={false} importantForAccessibility="no-hide-descendants">
    {source ? <Image source={source} onError={() => personalUri ? setFailedPersonal(personalUri) : setFailed(remote)} style={[styles.photo, { width: size * 0.875, height: size * 0.875 }]} resizeMode="contain" accessible={false} />
      : <AppIcon name={kind === 'food' ? 'carrot' : 'pot'} size={Math.round(size * 0.44)} color={colors.accentIcon} />}
  </View>;
}

const createStyles = () => StyleSheet.create({
  visual: { width: 64, height: 64, flexShrink: 0, backgroundColor: 'transparent',
    alignItems: 'center', justifyContent: 'center' },
  photo: { width: 56, height: 56, backgroundColor: 'transparent' },
});
