import React, { useEffect, useMemo, useState } from 'react';
import { Helmet, HelmetProvider } from 'react-helmet-async';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faChevronLeft } from '@fortawesome/free-solid-svg-icons';
import Header from '../components/Header';
import Footer from '../components/Footer';
import api from '../api/axios';
import '../styles/GuestStats.css';

// "2026-12-14" → local date (new Date("2026-12-14") would be UTC midnight and can show the day before)
function parseDay(day) {
    const [y, m, d] = String(day).split('-').map(Number);
    return new Date(y, m - 1, d);
}

// Day and month names written out per language: browsers often have no Macedonian or Albanian
// date data and silently fall back to English ("Mon, Dec 14, 2026")
const DATE_NAMES = {
    mk: {
        weekdays: ['недела', 'понеделник', 'вторник', 'среда', 'четврток', 'петок', 'сабота'],
        months: ['јануари', 'февруари', 'март', 'април', 'мај', 'јуни', 'јули', 'август', 'септември', 'октомври', 'ноември', 'декември'],
        monthsShort: ['јан', 'фев', 'мар', 'апр', 'мај', 'јун', 'јул', 'авг', 'сеп', 'окт', 'ное', 'дек'],
        long: (w, d, m, y) => `${w}, ${d} ${m} ${y}`,
        short: (d, m) => `${d} ${m}`,
    },
    sq: {
        weekdays: ['e diel', 'e hënë', 'e martë', 'e mërkurë', 'e enjte', 'e premte', 'e shtunë'],
        months: ['janar', 'shkurt', 'mars', 'prill', 'maj', 'qershor', 'korrik', 'gusht', 'shtator', 'tetor', 'nëntor', 'dhjetor'],
        monthsShort: ['jan', 'shk', 'mar', 'pri', 'maj', 'qer', 'korr', 'gush', 'sht', 'tet', 'nën', 'dhj'],
        long: (w, d, m, y) => `${w}, ${d} ${m} ${y}`,
        short: (d, m) => `${d} ${m}`,
    },
    en: {
        weekdays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
        months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
        monthsShort: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
        long: (w, d, m, y) => `${w}, ${d} ${m} ${y}`,
        short: (d, m) => `${d} ${m}`,
    },
    de: {
        weekdays: ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'],
        months: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'],
        monthsShort: ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.'],
        long: (w, d, m, y) => `${w}, ${d}. ${m} ${y}`,
        short: (d, m) => `${d}. ${m}`,
    },
};

function dateNames(language) {
    return DATE_NAMES[String(language || 'mk').slice(0, 2)] || DATE_NAMES.mk;
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// "Понеделник, 14 декември 2026" / "E hënë, 14 dhjetor 2026" / "Monday, 14 December 2026" / "Montag, 14. Dezember 2026"
function formatDayLong(day, language) {
    const n = dateNames(language);
    const date = parseDay(day);
    return capitalize(n.long(n.weekdays[date.getDay()], date.getDate(), n.months[date.getMonth()], date.getFullYear()));
}

// "14 дек" / "14 dhj" / "14 Dec" / "14. Dez."
function formatDayShort(day, language) {
    const n = dateNames(language);
    const date = parseDay(day);
    return n.short(date.getDate(), n.monthsShort[date.getMonth()]);
}

// Round the axis top up to 1, 2, 2.5 or 5 × a power of ten, so the gridlines get round numbers
function niceMax(value) {
    if (value <= 4) return 4;
    const power = 10 ** Math.floor(Math.log10(value));
    const step = [1, 2, 2.5, 5, 10].find(s => s * power >= value);
    return step * power;
}

function GuestStats() {
    const { t, i18n } = useTranslation();
    const navigate = useNavigate();
    const [days, setDays] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [hovered, setHovered] = useState(null);

    useEffect(() => {
        api.get('/api/admin/guests/daily-stats')
            .then(res => setDays(Array.isArray(res.data) ? res.data : []))
            .catch(() => setError(true))
            .finally(() => setLoading(false));
    }, []);

    const formatDay = (day) => formatDayShort(day, i18n.language);
    const formatDayFull = (day) => formatDayLong(day, i18n.language);

    const summary = useMemo(() => {
        const sum = (list) => list.reduce((acc, d) => acc + d.guestLogins, 0);
        const today = days[days.length - 1];
        const busiest = days.reduce((best, d) => (!best || d.guestLogins > best.guestLogins ? d : best), null);
        const peak = days.reduce((best, d) => (!best || d.peakGuestsOnline > best.peakGuestsOnline ? d : best), null);
        return {
            today,
            last30: sum(days.slice(-30)),
            last90: sum(days),
            busiest: busiest && busiest.guestLogins > 0 ? busiest : null,
            peak: peak && peak.peakGuestsOnline > 0 ? peak : null,
        };
    }, [days]);

    const axisMax = niceMax(Math.max(0, ...days.map(d => d.guestLogins)));
    const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => Math.round(axisMax * f * 10) / 10);
    // Label about every two weeks under the chart, plus the last day
    const labelEvery = 14;

    const daysWithGuests = days.filter(d => d.guestLogins > 0 || d.peakGuestsOnline > 0).slice().reverse();

    return (
        <div className="guest-stats-container">
            <HelmetProvider>
                <Helmet>
                    <title>{t('guestStats.title')}</title>
                </Helmet>
            </HelmetProvider>

            <Header />

            <main className="guest-stats-body">
                <div className="guest-stats-back-row">
                    <button
                        type="button"
                        className="add-form-back-button"
                        onClick={() => navigate('/monitoring')}
                        title={t('guestStats.back')}
                    >
                        <span className="back-icon">
                            <FontAwesomeIcon icon={faChevronLeft} />
                        </span>
                        {t('common.back')}
                    </button>
                </div>

                <h1 className="guest-stats-title">{t('guestStats.title')}</h1>
                <p className="guest-stats-subtitle">{t('guestStats.subtitle')}</p>

                {loading ? (
                    <div className="guest-stats-loading">
                        <img src={`${process.env.PUBLIC_URL}/images/loading.svg`} alt={t('monitoring.loading')} />
                    </div>
                ) : error ? (
                    <p className="guest-stats-empty">{t('guestStats.loadError')}</p>
                ) : (
                    <>
                        <div className="guest-stats-tiles">
                            <div className="guest-stats-tile">
                                <span className="guest-stats-tile-label">{t('guestStats.today')}</span>
                                <span className="guest-stats-tile-value">{summary.today?.guestLogins ?? 0}</span>
                                <span className="guest-stats-tile-note">
                                    {t('guestStats.mostAtOnceShort', { count: summary.today?.peakGuestsOnline ?? 0 })}
                                </span>
                            </div>
                            <div className="guest-stats-tile">
                                <span className="guest-stats-tile-label">{t('guestStats.last30')}</span>
                                <span className="guest-stats-tile-value">{summary.last30}</span>
                                <span className="guest-stats-tile-note">{t('guestStats.guestLogins')}</span>
                            </div>
                            <div className="guest-stats-tile">
                                <span className="guest-stats-tile-label">{t('guestStats.last90')}</span>
                                <span className="guest-stats-tile-value">{summary.last90}</span>
                                <span className="guest-stats-tile-note">{t('guestStats.guestLogins')}</span>
                            </div>
                            <div className="guest-stats-tile">
                                <span className="guest-stats-tile-label">{t('guestStats.busiestDay')}</span>
                                <span className="guest-stats-tile-value">
                                    {summary.busiest ? formatDay(summary.busiest.day) : '–'}
                                </span>
                                <span className="guest-stats-tile-note">
                                    {summary.busiest
                                        ? t('guestStats.loginsCount', { count: summary.busiest.guestLogins })
                                        : t('guestStats.noData')}
                                </span>
                            </div>
                        </div>

                        <section className="guest-stats-card">
                            <h2 className="guest-stats-card-title">{t('guestStats.chartTitle')}</h2>
                            <div className="guest-stats-chart" onMouseLeave={() => setHovered(null)}>
                                <div className="guest-stats-yaxis">
                                    {ticks.slice().reverse().map(v => <span key={v}>{v}</span>)}
                                </div>
                                <div className="guest-stats-plot">
                                    {ticks.map(v => (
                                        <div key={v} className="guest-stats-gridline" style={{ bottom: `${(v / axisMax) * 100}%` }} />
                                    ))}
                                    <div className="guest-stats-bars">
                                        {days.map((d, i) => (
                                            <div
                                                key={d.day}
                                                className={`guest-stats-bar-slot ${hovered === i ? 'hovered' : ''}`}
                                                onMouseEnter={() => setHovered(i)}
                                                onFocus={() => setHovered(i)}
                                                tabIndex={0}
                                                aria-label={`${formatDayFull(d.day)}: ${t('guestStats.loginsCount', { count: d.guestLogins })}, ${t('guestStats.mostAtOnceShort', { count: d.peakGuestsOnline })}`}
                                            >
                                                {d.guestLogins > 0 && (
                                                    <div
                                                        className="guest-stats-bar"
                                                        style={{ height: `${(d.guestLogins / axisMax) * 100}%` }}
                                                    />
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                    {hovered !== null && days[hovered] && (
                                        <div
                                            className="guest-stats-tooltip"
                                            style={{
                                                left: `${((hovered + 0.5) / days.length) * 100}%`,
                                                transform: `translateX(${hovered < days.length * 0.2 ? '0' : hovered > days.length * 0.8 ? '-100%' : '-50%'})`
                                            }}
                                        >
                                            <div className="guest-stats-tooltip-date">{formatDayFull(days[hovered].day)}</div>
                                            <div>{t('guestStats.guestLogins')}: <strong>{days[hovered].guestLogins}</strong></div>
                                            <div>{t('guestStats.mostAtOnce')}: <strong>{days[hovered].peakGuestsOnline}</strong></div>
                                        </div>
                                    )}
                                </div>
                                <div />
                                <div className="guest-stats-xaxis">
                                    {days.map((d, i) => (
                                        <span key={d.day} className="guest-stats-xlabel">
                                            {(i % labelEvery === 0 || i === days.length - 1) && (i === days.length - 1 ? t('guestStats.todayShort') : formatDay(d.day))}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        </section>

                        <section className="guest-stats-card">
                            <h2 className="guest-stats-card-title">{t('guestStats.tableTitle')}</h2>
                            {daysWithGuests.length === 0 ? (
                                <p className="guest-stats-empty">{t('guestStats.noData')}</p>
                            ) : (
                                <div className="guest-stats-table-wrap">
                                    <table className="guest-stats-table">
                                        <thead>
                                            <tr>
                                                <th>{t('guestStats.date')}</th>
                                                <th className="num">{t('guestStats.guestLogins')}</th>
                                                <th className="num">{t('guestStats.mostAtOnce')}</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {daysWithGuests.map(d => (
                                                <tr key={d.day}>
                                                    <td>{formatDayFull(d.day)}</td>
                                                    <td className="num">{d.guestLogins}</td>
                                                    <td className="num">{d.peakGuestsOnline}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                            <p className="guest-stats-footnote">{t('guestStats.footnote')}</p>
                        </section>
                    </>
                )}
            </main>

            <Footer />
        </div>
    );
}

export default GuestStats;
