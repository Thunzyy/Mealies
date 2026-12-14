import { createContext, useContext } from 'react';

/** True inside a sheet: fields and groups there take Norish's sand look instead of the page's. */
export const InSheet = createContext(false);
export const useInSheet = () => useContext(InSheet);
