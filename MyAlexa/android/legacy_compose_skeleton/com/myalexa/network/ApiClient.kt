package com.myalexa.network

import com.myalexa.auth.AuthManager
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.GET

interface MyAlexaApi {
    @GET("/v1/hindi/summary")
    suspend fun getHindiSummary(): Map<String, Any>

    @GET("/v1/geo/summary")
    suspend fun getGeoSummary(): Map<String, Any>

    @GET("/v1/maths/summary")
    suspend fun getMathsSummary(): Map<String, Any>
}

object ApiClient {
    fun create(baseUrl: String, authManager: AuthManager): MyAlexaApi {
        val authInterceptor = Interceptor { chain ->
            val token = authManager.getAccessToken()
            val req = chain.request().newBuilder().apply {
                if (!token.isNullOrBlank()) {
                    addHeader("Authorization", "Bearer $token")
                }
            }.build()
            chain.proceed(req)
        }

        val client = OkHttpClient.Builder()
            .addInterceptor(authInterceptor)
            .build()

        return Retrofit.Builder()
            .baseUrl(baseUrl)
            .client(client)
            .addConverterFactory(GsonConverterFactory.create())
            .build()
            .create(MyAlexaApi::class.java)
    }
}
