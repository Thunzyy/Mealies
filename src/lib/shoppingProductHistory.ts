import AsyncStorage from '@react-native-async-storage/async-storage';
import { createShoppingProductUsageStore } from './shoppingProductUsage';

export const shoppingProductHistory = createShoppingProductUsageStore(AsyncStorage);
