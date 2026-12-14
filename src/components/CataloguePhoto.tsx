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

// Static requires let Metro bundle every thumbnail for offline use on both platforms.
const photos = {
  "carrot": require('../../assets/catalogue/carrot.png'),
  "potato": require('../../assets/catalogue/potato.png'),
  "sweet-potato": require('../../assets/catalogue/sweet-potato.png'),
  "onion": require('../../assets/catalogue/onion.png'),
  "red-onion": require('../../assets/catalogue/red-onion.png'),
  "tomato": require('../../assets/catalogue/tomato.png'),
  "cucumber": require('../../assets/catalogue/cucumber.png'),
  "zucchini": require('../../assets/catalogue/zucchini.png'),
  "aubergine": require('../../assets/catalogue/aubergine.png'),
  "bell-pepper": require('../../assets/catalogue/bell-pepper.png'),
  "mushroom": require('../../assets/catalogue/mushroom.png'),
  "spinach": require('../../assets/catalogue/spinach.png'),
  "lettuce": require('../../assets/catalogue/lettuce.png'),
  "cauliflower": require('../../assets/catalogue/cauliflower.png'),
  "green-beans": require('../../assets/catalogue/green-beans.png'),
  "peas": require('../../assets/catalogue/peas.png'),
  "avocado": require('../../assets/catalogue/avocado.png'),
  "apple": require('../../assets/catalogue/apple.png'),
  "banana": require('../../assets/catalogue/banana.png'),
  "orange": require('../../assets/catalogue/orange.png'),
  "lime": require('../../assets/catalogue/lime.png'),
  "strawberry": require('../../assets/catalogue/strawberry.png'),
  "egg": require('../../assets/catalogue/egg.png'),
  "milk": require('../../assets/catalogue/milk.png'),
  "butter": require('../../assets/catalogue/butter.png'),
  "cream": require('../../assets/catalogue/cream.png'),
  "yogurt": require('../../assets/catalogue/yogurt.png'),
  "feta": require('../../assets/catalogue/feta.png'),
  "parmesan": require('../../assets/catalogue/parmesan.png'),
  "mozzarella": require('../../assets/catalogue/mozzarella.png'),
  "salmon": require('../../assets/catalogue/salmon.png'),
  "tuna": require('../../assets/catalogue/tuna.png'),
  "beef": require('../../assets/catalogue/beef.png'),
  "minced-beef": require('../../assets/catalogue/minced-beef.png'),
  "pork": require('../../assets/catalogue/pork.png'),
  "shrimp": require('../../assets/catalogue/shrimp.png'),
  "rice": require('../../assets/catalogue/rice.png'),
  "brown-rice": require('../../assets/catalogue/brown-rice.png'),
  "pasta": require('../../assets/catalogue/pasta.png'),
  "flour": require('../../assets/catalogue/flour.png'),
  "sugar": require('../../assets/catalogue/sugar.png'),
  "salt": require('../../assets/catalogue/salt.png'),
  "lentils": require('../../assets/catalogue/lentils.png'),
  "red-lentils": require('../../assets/catalogue/red-lentils.png'),
  "chickpeas": require('../../assets/catalogue/chickpeas.png'),
  "kidney-beans": require('../../assets/catalogue/kidney-beans.png'),
  "oats": require('../../assets/catalogue/oats.png'),
  "bread": require('../../assets/catalogue/bread.png'),
  "couscous": require('../../assets/catalogue/couscous.png'),
  "soy-sauce": require('../../assets/catalogue/soy-sauce.png'),
  "honey": require('../../assets/catalogue/honey.png'),
  "mustard": require('../../assets/catalogue/mustard.png'),
  "paprika": require('../../assets/catalogue/paprika.png'),
  "cumin": require('../../assets/catalogue/cumin.png'),
  "cinnamon": require('../../assets/catalogue/cinnamon.png'),
  "parsley": require('../../assets/catalogue/parsley.png'),
  "basil": require('../../assets/catalogue/basil.png'),
  "knife": require('../../assets/catalogue/knife.png'),
  "saucepan": require('../../assets/catalogue/saucepan.png'),
  "pot": require('../../assets/catalogue/pot.png'),
  "steamer": require('../../assets/catalogue/steamer.png'),
  "juicer": require('../../assets/catalogue/juicer.png'),
  "colander": require('../../assets/catalogue/colander.png'),
  "sieve": require('../../assets/catalogue/sieve.png'),
  "whisk": require('../../assets/catalogue/whisk.png'),
  "spatula": require('../../assets/catalogue/spatula.png'),
  "wooden-spoon": require('../../assets/catalogue/wooden-spoon.png'),
  "ladle": require('../../assets/catalogue/ladle.png'),
  "tongs": require('../../assets/catalogue/tongs.png'),
  "peeler": require('../../assets/catalogue/peeler.png'),
  "grater": require('../../assets/catalogue/grater.png'),
  "bowl": require('../../assets/catalogue/bowl.png'),
  "measuring-jug": require('../../assets/catalogue/measuring-jug.png'),
  "scale": require('../../assets/catalogue/scale.png'),
  "rolling-pin": require('../../assets/catalogue/rolling-pin.png'),
  "baking-dish": require('../../assets/catalogue/baking-dish.png'),
  "baking-tray": require('../../assets/catalogue/baking-tray.png'),
  "oven": require('../../assets/catalogue/oven.png'),
  "blender": require('../../assets/catalogue/blender.png'),
  "immersion-blender": require('../../assets/catalogue/immersion-blender.png'),
  "food-processor": require('../../assets/catalogue/food-processor.png'),
  "rice-cooker": require('../../assets/catalogue/rice-cooker.png'),
  "garlic-press": require('../../assets/catalogue/garlic-press.png'),
  chicken: require('../../assets/catalogue/chicken.png'),
  quinoa: require('../../assets/catalogue/quinoa.png'),
  broccoli: require('../../assets/catalogue/broccoli.png'),
  oil: require('../../assets/catalogue/oil.png'),
  garlic: require('../../assets/catalogue/garlic.png'),
  pepper: require('../../assets/catalogue/pepper.png'),
  lemon: require('../../assets/catalogue/lemon.png'),
  pan: require('../../assets/catalogue/pan.png'),
  board: require('../../assets/catalogue/board.png'),
};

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
