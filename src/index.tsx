import './polyfills';
import React from 'react';
import ReactDOM from 'react-dom/client';
import {createBrowserRouter, RouterProvider,} from "react-router-dom";
import './fonts/fonts.css';
import './index.css';
import './design.css';
import App from './App';
import Home from './Home';
import { APP } from './core/utils/routes';
import reportWebVitals from './reportWebVitals';
import Terms from "./core/components/legal/Terms";
import PrivacyPolicy from "./core/components/legal/PrivacyPolicy";
import ErrorPage from "./core/components/ErrorPage";
import Landing from "./core/components/landing";
import { sayPageOpening } from "./core/utils/pageOpening";

// (in the console: a wallet found locked while it was left open tells there whether the page was loaded anew)
sayPageOpening();

const router = createBrowserRouter([
    {
        path: "/",
        element: <Home/>,
        errorElement: <ErrorPage/>
    },
    {
        path: APP,
        element: <App/>,
        errorElement: <ErrorPage/>
    },
    {
        path: "/terms",
        element: <Terms/>,
    },
    {
        path: "/privacy-policy",
        element: <PrivacyPolicy/>,
    },
    {
        path: "/landing",
        element: <Landing/>,
    },
    {
        path: "/demo",
        element: <App startInDemoMode/>,
        errorElement: <ErrorPage/>
    },
]);

const root = document.getElementById('root') as HTMLElement;
const page = (
    <React.StrictMode>
        <RouterProvider router={router}/>
    </React.StrictMode>
);
// The landing is in the page already (see index.html): taken over as it is, so that one who has scrolled it stays
// where they are. Elsewhere it is there too, hidden, and the page takes its place: what hid it goes with it, for the
// page may be the landing after all (the storage couldn't be read as the start page asked it, and now it can).
if (root.querySelector('.landing') && !document.documentElement.classList.contains('is-app')) {
    ReactDOM.hydrateRoot(root, page);
} else {
    root.replaceChildren();
    document.documentElement.classList.remove('is-app');
    ReactDOM.createRoot(root).render(page);
}

// If you want to start measuring performance in your app, pass a function
// to log results (for example: reportWebVitals(console.log))
// or send to an analytics endpoint. Learn more: https://bit.ly/CRA-vitals
reportWebVitals();
