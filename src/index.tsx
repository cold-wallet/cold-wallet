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

const root = ReactDOM.createRoot(
    document.getElementById('root') as HTMLElement
);
root.render(
    <React.StrictMode>
        <RouterProvider router={router}/>
    </React.StrictMode>
);

// If you want to start measuring performance in your app, pass a function
// to log results (for example: reportWebVitals(console.log))
// or send to an analytics endpoint. Learn more: https://bit.ly/CRA-vitals
reportWebVitals();
