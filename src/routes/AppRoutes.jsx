import React from "react";
import { Routes, Route, Navigate, useParams } from "react-router-dom";
import PrivateRoute from "../components/PrivateRoute";
import FlagRoute from "../components/flags/FlagRoute";
import LoginPage from "../features/account/LoginPage";
import Error from "../pages/Errors/404Error";
import { Skeleton } from "antd";
import AuthPagesLoader from "../components/ui/AuthPagesLoader";
// import Payment from "../components/ui/Payment";
// import Payment from "../components/ui/TestCheckoutForm";

// React lazy components
const Converter = React.lazy(() => import("../pages/Converter"));
const ModelsPage = React.lazy(() => import("../features/models/ModelsPage"));
const StorePage = React.lazy(() => import("../features/store/StorePage"));
const CartPage = React.lazy(() => import("../features/store/CartPage"));
const CheckoutPage = React.lazy(() => import("../features/store/CheckoutPage"));
const CheckoutCompletePage = React.lazy(() => import("../features/store/CheckoutCompletePage"));
const PurchasesPage = React.lazy(() => import("../features/store/PurchasesPage"));
const ModelPage = React.lazy(() => import("../features/models/ModelPage"));
const ModelOverview = React.lazy(() => import("../features/models/ModelOverview"));
const ConceptsTab = React.lazy(() => import("../features/models/ConceptsTab"));
const ConceptSamples = React.lazy(() => import("../features/models/ConceptSamples"));
const CollectTab = React.lazy(() => import("../features/models/CollectTab"));
const TrainTab = React.lazy(() => import("../features/models/TrainTab"));
const TrainersTab = React.lazy(() => import("../features/models/TrainersTab"));
const SettingsTab = React.lazy(() => import("../features/models/SettingsTab"));

/** <Navigate> for an old address that carries an id, e.g. /store/classrooms/7 -> /classroom/7. */
function RedirectWithId({ to }) {
  const { id } = useParams();
  return <Navigate to={to.replace(":id", encodeURIComponent(id))} replace />;
}

/** Suspense boundary for a lazy page or tab. */
function Page({ children }) {
  return <React.Suspense fallback={<Skeleton active style={{ padding: "24px" }} />}>{children}</React.Suspense>;
}

const VideoSubtitlesDesigner = React.lazy(() =>
  import("../pages/VideoSubtitlesDesigner")
);
const VideoSubtitlesLibrary = React.lazy(() =>
  import("../pages/VideoSubtitlesLibrary")
);
const VideoSubtitlesMyLibrary = React.lazy(() =>
  import("../pages/VideoSubtitlesMyLibrary")
);
const VideoWithSubtitles = React.lazy(() =>
  import("../pages/VideoWithSubtitles")
);
// Teach and learn: classrooms and courses (src/features/teach).
const ClassroomsPage = React.lazy(() => import("../features/teach/ClassroomsPage"));
const NewClassroomPage = React.lazy(() => import("../features/teach/NewClassroomPage"));
const FindClassroomsPage = React.lazy(() => import("../features/teach/FindClassroomsPage"));
const RequestsPage = React.lazy(() => import("../features/teach/RequestsPage"));
const ClassroomPage = React.lazy(() => import("../features/teach/ClassroomPage"));
const CoursesPage = React.lazy(() => import("../features/teach/CoursesPage"));
const CoursePage = React.lazy(() => import("../features/teach/CoursePage"));
const AccountPage = React.lazy(() => import("../features/account/AccountPage"));
const PublicUserProfile = React.lazy(() =>
  import("../pages/PublicUserProfile")
);
const SignupPage = React.lazy(() => import("../features/account/SignupPage"));
// // const Payment = React.lazy(() => import("../components/ui/Payment"));
const ForgotPasswordPage = React.lazy(() =>
  import("../features/account/PasswordPages").then((m) => ({ default: m.ForgotPasswordPage }))
);
const ResetPasswordPage = React.lazy(() =>
  import("../features/account/PasswordPages").then((m) => ({ default: m.ResetPasswordPage }))
);
const ContactUs = React.lazy(() => import("../pages/ContactUs"));
const HubPage = React.lazy(() => import("../features/destinations/HubPage"));
const AccessibilityPage = React.lazy(() => import("../features/preferences/AccessibilityPage"));
const HomeSetupPage = React.lazy(() => import("../features/home/HomeSetupPage"));
const PrivacyPage = React.lazy(() => import("../features/privacy/PrivacyPage"));
const Dashboard = React.lazy(() => import("../pages/Dashboard"));
// TalkMotion 2.0 Conversation Mode
const ConversationStart = React.lazy(() =>
  import("../features/conversation/pages/ConversationStart")
);
const ConversationPage = React.lazy(() =>
  import("../features/conversation/pages/ConversationPage")
);
const JoinPage = React.lazy(() => import("../features/conversation/pages/JoinPage"));
const SpeakingForMePage = React.lazy(() => import("../features/speakingForMe/SpeakingForMePage"));
const ExplainPage = React.lazy(() => import("../features/explain/ExplainEntry"));
const ShowTextPage = React.lazy(() => import("../features/showText/ShowTextPage"));
const PhrasesPage = React.lazy(() => import("../features/speakingForMe/PhrasesPage"));
const PassPage = React.lazy(() => import("../features/pass/PassPage"));
const LearnPage = React.lazy(() => import("../features/learn/LearnPage"));
const LessonPage = React.lazy(() => import("../features/learn/LessonPage"));
const GamesPage = React.lazy(() => import("../features/games/GamesPage"));
const GamePage = React.lazy(() => import("../features/games/GamePage"));
const SignDictionaryPage = React.lazy(() => import("../features/signDictionary/DictionaryPage"));
const SignWordPage = React.lazy(() => import("../features/signDictionary/WordPage"));
const MySignRecordingsPage = React.lazy(() => import("../features/signDictionary/MyRecordingsPage"));
const CheckSignsPage = React.lazy(() => import("../features/signDictionary/CheckPage"));
const CommunityPostsPage = React.lazy(() => import("../features/community/PostsPage"));
const CommunityThreadPage = React.lazy(() => import("../features/community/ThreadPage"));
const ModeratePage = React.lazy(() => import("../features/community/ModeratePage"));
const ConversationHistory = React.lazy(() =>
  import("../features/conversation/pages/ConversationHistory")
);
const LocationsPage = React.lazy(() => import("../features/locations/LocationsPage"));
const LocationDetail = React.lazy(() => import("../features/locations/LocationDetail"));
const AnalyticsPage = React.lazy(() => import("../features/admin/AnalyticsPage"));
const GuestConversationPage = React.lazy(() =>
  import("../features/conversation/pages/GuestConversationPage")
);
const HomePage = React.lazy(() => import("../features/home/HomePage"));
const SignBoardPage = React.lazy(() => import("../features/signBoard/SignBoardPage"));

function AppRoutes(props) {
  const { sm, md, collapsedWidth } = props;
  const skeletonStyle = { padding: "24px", height: "90vh" };

  return (
    <Routes>
      <Route element={<PrivateRoute />}>
        <Route
          index
          path="/"
          element={
            <React.Suspense
              fallback={<Skeleton active style={skeletonStyle} />}
            >
              <HomePage sm={sm} />
            </React.Suspense>
          }
        />
      </Route>
      <Route path="/dashboard" element={<PrivateRoute />}>
        <Route
          path="/dashboard"
          element={
            <React.Suspense
              fallback={<Skeleton active style={skeletonStyle} />}
            >
              <HomePage sm={sm} />
            </React.Suspense>
          }
        />
      </Route>
      <Route exact path="/converter" element={<PrivateRoute />}>
        <Route
          path="/converter"
          element={
            <React.Suspense
              fallback={<Skeleton active style={skeletonStyle} />}
            >
              <Converter
                sm={sm}
                md={md}
                collapsedWidth={collapsedWidth}
              />
            </React.Suspense>
          }
        />
      </Route>
      {/* Models hub. /models lists your models; /models/:modelId has tabs for words and phrases,
          recording, training, trainers and settings. The old trainer pages and model lists
          redirect into it, and the store moved to /store/models. */}
      <Route path="/models" element={<FlagRoute flag="legacy_models_visible" />}>
        <Route index element={<Page><ModelsPage /></Page>} />
        <Route path="training-models" element={<Navigate to="/models?show=trainable" replace />} />
        <Route path=":modelId" element={<Page><ModelPage /></Page>}>
          <Route index element={<Page><ModelOverview /></Page>} />
          <Route path="concepts" element={<Page><ConceptsTab /></Page>} />
          <Route path="concepts/:concept" element={<Page><ConceptSamples /></Page>} />
          <Route path="collect" element={<Page><CollectTab /></Page>} />
          <Route path="train" element={<Page><TrainTab /></Page>} />
          <Route path="trainers" element={<Page><TrainersTab /></Page>} />
          <Route path="settings" element={<Page><SettingsTab /></Page>} />
          <Route path="files" element={<Navigate to="../concepts" replace />} />
        </Route>
      </Route>
      <Route path="/store" element={<FlagRoute flag="legacy_models_visible" />}>
        <Route path="models" element={<Page><StorePage /></Page>} />
        <Route path="cart" element={<Page><CartPage /></Page>} />
        <Route path="checkout" element={<Page><CheckoutPage /></Page>} />
        <Route path="checkout/complete" element={<Page><CheckoutCompletePage /></Page>} />
        <Route path="purchases" element={<Page><PurchasesPage /></Page>} />
      </Route>
      <Route path="/cart" element={<Navigate to="/store/cart" replace />} />
      <Route path="/payment" element={<Navigate to="/store/checkout" replace />} />
      <Route path="/payment-confirmation" element={<Navigate to="/store/purchases" replace />} />
      <Route path="/my-subscriptions" element={<Navigate to="/store/purchases" replace />} />
      <Route path="/my-models" element={<Navigate to="/models" replace />} />
      <Route path="/trainer/*" element={<Navigate to="/models" replace />} />

      {/* The sidebar's Learning group used to link here; there is no page of its own. */}
      <Route path="/video-subtitles" element={<Navigate to="/video-subtitles/mylibrary" replace />} />

      <Route
        path="/video-subtitles/designer"
        element={<PrivateRoute />}
      >
        <Route
          path="/video-subtitles/designer"
          element={
            <React.Suspense
              fallback={<Skeleton active style={skeletonStyle} />}
            >
              <VideoSubtitlesDesigner />
            </React.Suspense>
          }
        />
      </Route>

      <Route
        path="/video-subtitles/designer/:recordingId"
        element={<PrivateRoute />}
      >
        <Route
          path="/video-subtitles/designer/:recordingId"
          element={
            <React.Suspense
              fallback={<Skeleton active style={skeletonStyle} />}
            >
              <VideoSubtitlesDesigner />
            </React.Suspense>
          }
        />
      </Route>

      <Route
        path="/video-subtitles/library"
        element={<PrivateRoute />}
      >
        <Route
          path="/video-subtitles/library"
          element={
            <React.Suspense
              fallback={<Skeleton active style={skeletonStyle} />}
            >
              <VideoSubtitlesLibrary />
            </React.Suspense>
          }
        />
      </Route>

      <Route
        path="/video-subtitles/mylibrary"
        element={<PrivateRoute />}
      >
        <Route
          path="/video-subtitles/mylibrary"
          element={
            <React.Suspense
              fallback={<Skeleton active style={skeletonStyle} />}
            >
              <VideoSubtitlesMyLibrary />
            </React.Suspense>
          }
        />
      </Route>

      <Route
        path="/video-subtitles/library/:recordingId"
        element={<PrivateRoute />}
      >
        <Route
          path="/video-subtitles/library/:recordingId"
          element={
            <React.Suspense
              fallback={<Skeleton active style={skeletonStyle} />}
            >
              <VideoWithSubtitles />
            </React.Suspense>
          }
        />
      </Route>

      {/* Teach and learn. Classrooms: list, start, join, requests, one classroom. Courses: list
          and one course or section. Older addresses redirect here. */}
      <Route element={<PrivateRoute />}>
        <Route path="/classrooms" element={<Page><ClassroomsPage /></Page>} />
        <Route path="/classrooms/new" element={<Page><NewClassroomPage /></Page>} />
        <Route path="/classrooms/find" element={<Page><FindClassroomsPage /></Page>} />
        <Route path="/classrooms/requests" element={<Page><RequestsPage /></Page>} />
        <Route path="/classroom/:classroomId" element={<Page><ClassroomPage /></Page>} />
        <Route path="/courses" element={<Page><CoursesPage /></Page>} />
        <Route path="/courses/:courseId" element={<Page><CoursePage /></Page>} />
      </Route>
      <Route path="/courses/tree-manager" element={<Navigate to="/courses" replace />} />
      <Route path="/video-subtitles/folder-manager" element={<Navigate to="/courses" replace />} />
      <Route path="/video-subtitles/folder-manager/:id" element={<RedirectWithId to="/courses/:id" />} />
      <Route path="/staff-rooms" element={<Navigate to="/classrooms?show=teaching" replace />} />
      <Route path="/video-subtitles/staff-classrooms" element={<Navigate to="/classrooms?show=teaching" replace />} />
      <Route path="/video-subtitles/classrooms" element={<Navigate to="/classrooms" replace />} />
      <Route path="/video-subtitles/classrooms/:id" element={<RedirectWithId to="/classroom/:id" />} />
      <Route path="/store/classrooms" element={<Navigate to="/classrooms/find" replace />} />
      <Route path="/store/classrooms/:id" element={<RedirectWithId to="/classroom/:id" />} />

      <Route path="/profile/:username" element={<PrivateRoute />}>
        <Route
          path="/profile/:username"
          element={
            <React.Suspense
              fallback={<Skeleton active style={skeletonStyle} />}
            >
              <PublicUserProfile collapsedWidth={collapsedWidth} />
            </React.Suspense>
          }
        />
      </Route>

      <Route path="/profile" element={<PrivateRoute />}>
        <Route
          path="/profile"
          exact
          element={
            <React.Suspense
              fallback={<Skeleton active style={skeletonStyle} />}
            >
              <AccountPage />
            </React.Suspense>
          }
        />
      </Route>

      {/* Settings and profile are one "My account" page now. */}
      <Route path="/setting" element={<Navigate to="/profile" replace />} />





      <Route
        path="/signup"
        exact
        element={
          <React.Suspense fallback={<AuthPagesLoader />}>
            <SignupPage />
          </React.Suspense>
        }
      />

      <Route
        path="/resetpassword"
        exact
        element={
          <React.Suspense fallback={<AuthPagesLoader />}>
            <ResetPasswordPage />
          </React.Suspense>
        }
      />

      <Route path="/login" exact element={<LoginPage />} />

      <Route
        path="/forgetpassword"
        exact
        element={
          <React.Suspense fallback={<AuthPagesLoader />}>
            <ForgotPasswordPage />
          </React.Suspense>
        }
      />

      <Route
        path="/contact-us"
        exact
        element={
          <React.Suspense
            fallback={<Skeleton active style={skeletonStyle} />}
          >
            <ContactUs collapsedWidth={collapsedWidth} />
          </React.Suspense>
        }
      />

      {/* Conversation Mode (TalkMotion 2.0 API). Signed-in owners need conversation_v2;
          joining by code is public, because the person joining may have no account. */}
      <Route
        path="/conversation"
        element={<FlagRoute flag="conversation_v2" auth="api" fallback="404" />}
      >
        <Route
          path="/conversation"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <ConversationStart />
            </React.Suspense>
          }
        />
        <Route
          path="history"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <ConversationHistory />
            </React.Suspense>
          }
        />
        <Route
          path="speaking"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <SpeakingForMePage />
            </React.Suspense>
          }
        />
        <Route
          path=":conversationId"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <ConversationPage />
            </React.Suspense>
          }
        />
      </Route>

      {/* Deaf-first WP4: the destinations' own pages, behind the destinations flag. */}
      <Route path="/communicate" element={<FlagRoute flag="destinations" fallback="404" />}>
        <Route
          path="/communicate"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <HubPage destination="communicate" />
            </React.Suspense>
          }
        />
      </Route>
      <Route path="/learning" element={<FlagRoute flag="destinations" fallback="404" />}>
        <Route
          path="/learning"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <HubPage destination="learn" />
            </React.Suspense>
          }
        />
      </Route>
      <Route path="/community" element={<FlagRoute flag="destinations" fallback="404" />}>
        <Route
          path="/community"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <HubPage destination="community" />
            </React.Suspense>
          }
        />
      </Route>
      {/* Deaf-first WP3: Accessibility settings, for anyone signed in either way. */}
      <Route path="/me/accessibility" element={<FlagRoute flag="preferences" auth="any" fallback="404" />}>
        <Route
          path="/me/accessibility"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <AccessibilityPage />
            </React.Suspense>
          }
        />
      </Route>
      {/* Deaf-first WP13: what is kept and for how long, a copy of my data, asking to delete my
          account. The API only, so an API session; without the flag the page is not there. */}
      <Route path="/me/privacy" element={<FlagRoute flag="history_privacy" auth="api" fallback="404" />}>
        <Route
          path="/me/privacy"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <PrivacyPage />
            </React.Suspense>
          }
        />
      </Route>
      {/* Deaf-first WP5-5: change the onboarding answers (what Home shows, how conversations start). */}
      <Route path="/me/start" element={<FlagRoute flag="destinations" auth="any" fallback="404" />}>
        <Route
          path="/me/start"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <HomeSetupPage />
            </React.Suspense>
          }
        />
      </Route>
      <Route path="/me" element={<FlagRoute flag="destinations" fallback="404" />}>
        <Route
          path="/me"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <HubPage destination="me" />
            </React.Suspense>
          }
        />
      </Route>

      {/* Explain a letter or form in plain English (doc 14): API account, conversation_v2. */}
      <Route path="/explain" element={<FlagRoute flag="conversation_v2" auth="api" fallback="404" />}>
        <Route
          path="/explain"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <ExplainPage />
            </React.Suspense>
          }
        />
      </Route>

      {/* Show text (Deaf-first WP8, flag `show_text`): no account needed, so no PrivateRoute; the
          page itself is the 404 page while the flag is off. */}
      <Route
        path="/show"
        element={
          <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
            <ShowTextPage />
          </React.Suspense>
        }
      />

      {/* The phrase board on a page of its own (Deaf-first WP9, flag `phrase_board`): no account
          needed (the built-in phrases), so no PrivateRoute; the 404 page while the flag is off. */}
      <Route
        path="/phrases"
        element={
          <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
            <PhrasesPage />
          </React.Suspense>
        }
      />

      {/* Communication Pass (Deaf-first WP10, flag `communication_pass`): the page itself is the
          404 page while the flag is off, and asks for an account when nobody is signed in (it
          must also open from the copy kept on the device when the connection is gone, so no
          PrivateRoute, which waits for the server). */}
      <Route
        path="/pass"
        element={
          <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
            <PassPage />
          </React.Suspense>
        }
      />

      {/* Learn signs at home, for families (doc 14): API account, conversation_v2. */}
      <Route path="/learn" element={<FlagRoute flag="conversation_v2" auth="api" fallback="404" />}>
        <Route
          path="/learn"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <LearnPage />
            </React.Suspense>
          }
        />
      </Route>

      {/* A set of signs as a lesson (Deaf-first WP19): API account, flag lesson_player. */}
      <Route path="/learn/lesson/:lessonKey" element={<FlagRoute flag="lesson_player" auth="api" fallback="404" />}>
        <Route
          index
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <LessonPage />
            </React.Suspense>
          }
        />
      </Route>

      {/* The community (Deaf-first WP22): API account, flag community. */}
      <Route path="/community/posts" element={<FlagRoute flag="community" auth="api" fallback="404" />}>
        <Route
          index
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <CommunityPostsPage />
            </React.Suspense>
          }
        />
        <Route
          path=":postId"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <CommunityThreadPage />
            </React.Suspense>
          }
        />
      </Route>
      <Route path="/community/moderate" element={<FlagRoute flag="community" auth="api" fallback="404" />}>
        <Route
          index
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <ModeratePage />
            </React.Suspense>
          }
        />
      </Route>

      {/* Games without a clock (Deaf-first WP20): API account, flag games. */}
      <Route path="/learn/games" element={<FlagRoute flag="games" auth="api" fallback="404" />}>
        <Route
          index
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <GamesPage />
            </React.Suspense>
          }
        />
        <Route
          path=":gameId"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <GamePage />
            </React.Suspense>
          }
        />
      </Route>

      {/* What a person offered to the sign dictionary: also without the flag, to take it back. */}
      <Route path="/learn/dictionary/mine" element={<PrivateRoute auth="api" />}>
        <Route
          index
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <MySignRecordingsPage />
            </React.Suspense>
          }
        />
      </Route>

      {/* The sign dictionary (Deaf-first WP17, WP18): API account, flag sign_dictionary. */}
      <Route path="/learn/dictionary" element={<FlagRoute flag="sign_dictionary" auth="api" fallback="404" />}>
        <Route
          index
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <SignDictionaryPage />
            </React.Suspense>
          }
        />
        <Route
          path="check"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <CheckSignsPage />
            </React.Suspense>
          }
        />
        <Route
          path=":wordId"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <SignWordPage />
            </React.Suspense>
          }
        />
      </Route>

      {/* "Signs to record": sign experts record the words the avatar spells (classic session). */}
      <Route path="/signs-to-record" element={<PrivateRoute />}>
        <Route
          path="/signs-to-record"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <SignBoardPage />
            </React.Suspense>
          }
        />
      </Route>

      {/* Venue locations (pharmacies, clinics) and platform analytics: API session only. */}
      <Route path="/locations" element={<PrivateRoute auth="api" />}>
        <Route
          path="/locations"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <LocationsPage />
            </React.Suspense>
          }
        />
        <Route
          path=":locationId"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <LocationDetail />
            </React.Suspense>
          }
        />
      </Route>
      <Route path="/admin/analytics" element={<PrivateRoute auth="api" />}>
        <Route
          path="/admin/analytics"
          element={
            <React.Suspense fallback={<Skeleton active style={skeletonStyle} />}>
              <AnalyticsPage />
            </React.Suspense>
          }
        />
      </Route>
      <Route
        path="/join"
        element={
          <React.Suspense fallback={<AuthPagesLoader />}>
            <JoinPage />
          </React.Suspense>
        }
      />
      <Route
        path="/c/:code"
        element={
          <React.Suspense fallback={<AuthPagesLoader />}>
            <JoinPage />
          </React.Suspense>
        }
      />
      <Route
        path="/join/live/:conversationId"
        element={
          <React.Suspense fallback={<AuthPagesLoader />}>
            <GuestConversationPage />
          </React.Suspense>
        }
      />

      <Route path="*" element={<Error />} />
    </Routes>
  );
}

export default AppRoutes;
