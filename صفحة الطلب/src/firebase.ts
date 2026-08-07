import { initializeApp } from 'firebase/app';
import { getDatabase } from 'firebase/database';

const firebaseConfig = {
    apiKey: "AIzaSyDXyrq4McvkYJ4oy2ARxPrrZzzXPNhJySE",
    projectId: "pos-1-be57e",
    databaseURL: "https://pos-1-be57e-default-rtdb.europe-west1.firebasedatabase.app"
};

export const app = initializeApp(firebaseConfig);
export const db = getDatabase(app);
